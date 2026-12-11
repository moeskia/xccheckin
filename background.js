const XINGCHI_ORIGIN = 'https://xingchiapi.com';
const CHATFLOWS_ORIGIN = 'https://ai.chatflowsai.com';
const BASE_URL = `${XINGCHI_ORIGIN}/api/v1`;
const ALARM_NAME = 'daily_checkin_alarm';
const SITES = {
  xingchi: { name: '星驰API', origin: XINGCHI_ORIGIN, authKey: 'authData', stateKey: 'xingchiCheckin' },
  chatflows: { name: 'Chatflows AI', origin: CHATFLOWS_ORIGIN, authKey: 'chatflowsAuthData', stateKey: 'chatflowsCheckin' }
};

const DEFAULT_CONFIG = {
  autoCheckinOnStartup: true,
  dailyAlarmEnabled: true,
  enableNotification: true
};

const DEFAULT_CHECKIN_STATE = {
  lastCheckinDate: '',
  lastCheckinStatus: 'none', // 'none' | 'success' | 'already' | 'disabled' | 'error' | 'no_token'
  lastCheckinMsg: '尚未执行签到',
  lastCheckinTime: null
};

const DONE_STATUSES = ['success', 'already', 'disabled'];
const authUpdates = new Map();

// 星驰在北京时间零点重置，Chatflows 在北京时间中午重置。
function getCheckinDate(site) {
  const resetHour = site === 'chatflows' ? 12 : 0;
  return new Date(Date.now() + (8 - resetHour) * 3600 * 1000).toISOString().slice(0, 10);
}

async function getConfig() {
  const { config } = await chrome.storage.local.get('config');
  return { ...DEFAULT_CONFIG, ...config };
}

async function getSiteContext(site) {
  const { authKey, stateKey } = SITES[site];
  const stored = await chrome.storage.local.get(['config', authKey, stateKey]);
  const authData = stored[authKey];
  const accountId = authData?.user?.id ?? null;
  const state = stored[stateKey];
  // 旧版把星驰签到结果保存在 config 中。
  const legacyState = site === 'xingchi' && !state ? stored.config : null;
  const checkin = state?.accountId === accountId ? state : legacyState;
  return { authData, accountId, config: { ...DEFAULT_CONFIG, ...stored.config, ...DEFAULT_CHECKIN_STATE, ...checkin } };
}

async function updateConfig(newConfig) {
  const config = await getConfig();
  const merged = { ...config, ...newConfig };
  await chrome.storage.local.set({ config: merged });
  return merged;
}

function showNotification(title, message, isError = false) {
  getConfig().then((config) => {
    if (!config.enableNotification) return;
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title,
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

// 同一站点的登录同步、退出与续期结果按顺序写入。
function queueAuthUpdate(site, update) {
  const previous = authUpdates.get(site) || Promise.resolve();
  const next = previous.catch(() => {}).then(update);
  authUpdates.set(site, next);
  return next;
}

// 服务端会轮换 refresh token，必须每次从 storage 读取最新值
async function refreshAuthToken(site, expiredToken) {
  const { authKey, origin } = SITES[site];
  const { [authKey]: authData } = await chrome.storage.local.get(authKey);
  if (authData?.authToken !== expiredToken || !authData?.refreshToken) return null;
  const res = await fetch(`${origin}/api/v1/auth/refresh`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: authData.refreshToken })
  });
  const { ok, data, body } = await parseResponse(res);
  if (res.status === 429 || res.status >= 500) {
    throw new Error(body.message || `暂时无法续期（HTTP ${res.status}）`);
  }
  if (!ok || !data.access_token) return null;
  return queueAuthUpdate(site, async () => {
    const { [authKey]: currentAuth } = await chrome.storage.local.get(authKey);
    if (currentAuth?.authToken !== expiredToken || currentAuth.refreshToken !== authData.refreshToken) return null;
    const newAuth = {
      ...currentAuth,
      authToken: data.access_token,
      refreshToken: data.refresh_token || authData.refreshToken,
      expiresAt: Date.now() + (data.expires_in || 3600) * 1000
    };
    await chrome.storage.local.set({ [authKey]: newAuth });
    console.log(`[${SITES[site].name} 自动签到] 令牌刷新成功`);
    return newAuth.authToken;
  });
}

async function requestXingchiCheckin(method, token) {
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

async function requestChatflowsCheckin(method, token) {
  const path = method === 'GET' ? '/api/checkin/status' : '/api/checkin';
  const send = () => fetch(`${CHATFLOWS_ORIGIN}${path}`, {
    method,
    redirect: 'error',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  });

  let res;
  if (method === 'POST') {
    const { authKey } = SITES.chatflows;
    const { pending } = await queueAuthUpdate('chatflows', async () => {
      const { [authKey]: currentAuth } = await chrome.storage.local.get(authKey);
      // 只将校验和发出请求放进队列，等待响应期间仍可退出登录。
      return { pending: currentAuth?.authToken === token ? send() : null };
    });
    if (!pending) return { cancelled: true };
    res = await pending;
  } else {
    res = await send();
  }

  const result = await parseResponse(res);
  return result.status === 401 || result.body.code === 401 ? { needRefresh: true } : result;
}

// 401 时刷新一次令牌后重试；返回 null 表示会话失效
async function requestWithRefresh(site, method, token) {
  const request = site === 'xingchi' ? requestXingchiCheckin : requestChatflowsCheckin;
  let res = await request(method, token);
  if (!res.needRefresh) return { res, token };
  console.log('[自动签到] 令牌过期，尝试刷新...');
  const refreshed = await refreshAuthToken(site, token);
  if (!refreshed) return null;
  res = await request(method, refreshed);
  return res.needRefresh ? null : { res, token: refreshed };
}

async function doCheckin(site, isManual) {
  const today = getCheckinDate(site);
  const { config, authData, accountId } = await getSiteContext(site);
  const { name, stateKey } = SITES[site];

  if (site === 'xingchi' && !isManual && config.lastCheckinDate === today && DONE_STATUSES.includes(config.lastCheckinStatus)) {
    return { success: true, status: config.lastCheckinStatus, message: config.lastCheckinMsg };
  }

  const finish = async (status, msg, notifyTitle, extra = {}) => {
    const done = DONE_STATUSES.includes(status);
    // 自动触发时同一失败状态只通知一次，避免每小时重复弹窗
    const changed = config.lastCheckinStatus !== status || config.lastCheckinMsg !== msg;
    await chrome.storage.local.set({
      [stateKey]: {
        accountId,
        lastCheckinDate: done ? today : config.lastCheckinDate,
        lastCheckinStatus: status,
        lastCheckinMsg: msg,
        lastCheckinTime: Date.now()
      }
    });
    if (notifyTitle && (isManual || status === 'success' || (!done && changed))) {
      showNotification(notifyTitle, msg, !done);
    }
    return { success: done, status, message: msg, ...extra };
  };

  try {
    return await (site === 'xingchi' ? doXingchiCheckin(authData, finish) : doChatflowsCheckin(authData, finish));
  } catch (err) {
    console.warn(`[${name} 自动签到]`, err);
    const msg = `签到请求异常：${err.message || err}`;
    return finish('error', msg, isManual ? `${name} 签到失败` : null);
  }
}

async function doXingchiCheckin(authData, finish) {
  if (!authData || !authData.authToken) {
    return finish('no_token', '未检测到星驰API登录凭据，请先在浏览器登录星驰API控制台', '未登录星驰API');
  }

  const expiredMsg = '登录会话已过期，请重新登录星驰API控制台';

  const statusResult = await requestWithRefresh('xingchi', 'GET', authData.authToken);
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

  const postResult = await requestWithRefresh('xingchi', 'POST', statusResult.token);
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

async function doChatflowsCheckin(authData, finish) {
  if (!authData?.authToken) {
    return finish('no_token', '请先登录 Chatflows AI', null);
  }

  const expired = () => finish('no_token', '登录会话已过期，请重新登录 Chatflows AI', 'Chatflows AI 会话已失效');
  const failureTitle = 'Chatflows AI 签到失败';
  const already = () => finish('already', '本轮已签到', 'Chatflows AI 签到提醒');
  const status = await requestWithRefresh('chatflows', 'GET', authData.authToken);
  if (!status) return expired();
  if (!status.res.ok) {
    return finish('error', status.res.body.message || `获取签到状态失败（HTTP ${status.res.status}）`, failureTitle);
  }
  if (status.res.data.can_checkin === false) return already();
  if (status.res.data.can_checkin !== true) return finish('error', '无法读取 Chatflows AI 签到状态', failureTitle);

  const claim = await requestWithRefresh('chatflows', 'POST', status.token);
  if (!claim) return expired();
  const { res } = claim;
  if (res.cancelled) return { success: false, status: 'cancelled', message: '登录会话已变更，本次签到已取消' };
  if (res.ok) {
    const { amount } = res.data;
    const message = amount == null ? '签到成功！' : `签到成功，获得 ${amount} 额度！`;
    return finish('success', message, 'Chatflows AI 签到成功');
  }
  if (res.status === 409 || res.body.code === 409) return already();
  return finish('error', res.body.message || `签到失败（HTTP ${res.status}）`, failureTitle);
}

const inflightCheckins = new Map();

// 同一站点的多个触发源共用正在执行的签到。
function runCheckin(site, isManual = false) {
  if (!inflightCheckins.has(site)) {
    const checkin = doCheckin(site, isManual)
      .catch((err) => {
        console.warn(`[${SITES[site].name} 自动签到]`, err);
        return { success: false, status: 'error', message: `无法读取或保存签到状态：${err.message || err}` };
      })
      .finally(() => inflightCheckins.delete(site));
    inflightCheckins.set(site, checkin);
  }
  return inflightCheckins.get(site);
}

function runAllCheckins() {
  return Promise.all(Object.keys(SITES).map((site) => runCheckin(site)));
}

// 浏览器重启后 alarm 可能被清除，SW 每次启动都检查一遍
chrome.alarms.get(ALARM_NAME).then((alarm) => {
  if (!alarm) chrome.alarms.create(ALARM_NAME, { periodInMinutes: 60 });
});

chrome.runtime.onStartup.addListener(async () => {
  const config = await getConfig();
  if (config.autoCheckinOnStartup) {
    // 延迟执行，避开启动初期网络未就绪
    setTimeout(runAllCheckins, 3000);
  }
});

chrome.runtime.onInstalled.addListener(async (details) => {
  const config = await getConfig();
  if (details.reason === 'install') {
    showNotification('API 签到助手已安装', '登录星驰API或 Chatflows AI 即可开启每日自动签到');
  } else if (config.autoCheckinOnStartup) {
    return runAllCheckins();
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  const config = await getConfig();
  if (config.dailyAlarmEnabled) return runAllCheckins();
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || !request.type) return false;
  const site = request.site ?? 'xingchi';
  if (typeof site !== 'string' || !Object.hasOwn(SITES, site)) return false;

  switch (request.type) {
    case 'SYNC_AUTH_DATA': {
      const senderSite = Object.keys(SITES).find((id) => SITES[id].origin === sender.origin);
      if (!senderSite || sender.tab?.incognito) return false;
      queueAuthUpdate(senderSite, () => syncAuthData(senderSite, request.payload || {}))
        .then(sendResponse, () => sendResponse({ success: false }));
      return true;
    }

    case 'TRIGGER_CHECKIN': {
      runCheckin(site, true).then(sendResponse);
      return true;
    }

    case 'GET_STATUS_INFO': {
      getStatusInfo(site).then(sendResponse, () => sendResponse(null));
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

async function syncAuthData(site, payload) {
  const { authKey } = SITES[site];
  if (!payload.authToken) {
    if (site === 'chatflows') await chrome.storage.local.remove(authKey);
    return { success: true };
  }

  const { [authKey]: oldAuth = {} } = await chrome.storage.local.get(authKey);
  if (payload.authToken === oldAuth.pageToken) {
    // 保留后台轮换过的令牌，并把新令牌回写到来源站点。
    const { authToken, refreshToken, expiresAt } = oldAuth;
    runCheckin(site);
    return {
      success: true,
      newerAuth: authToken !== payload.authToken ? { authToken, refreshToken, expiresAt } : null
    };
  }

  const sameAccount = payload.user?.id != null && payload.user.id === oldAuth.user?.id;
  const previous = sameAccount || payload.authToken === oldAuth.authToken ? oldAuth : {};
  const newAuth = {
    authToken: payload.authToken,
    pageToken: payload.authToken,
    refreshToken: payload.refreshToken || previous.refreshToken,
    user: payload.user || previous.user,
    expiresAt: payload.expiresAt || previous.expiresAt,
    updatedAt: Date.now()
  };
  await chrome.storage.local.set({ [authKey]: newAuth });

  const inflight = inflightCheckins.get(site);
  if (inflight) inflight.then(() => runCheckin(site));
  else runCheckin(site);
  return { success: true };
}

async function getStatusInfo(site) {
  const { config, authData } = await getSiteContext(site);
  let hasAuth = Boolean(authData?.authToken);
  let checkinDetail = null;
  if (hasAuth) {
    try {
      const request = site === 'xingchi' ? requestXingchiCheckin : requestChatflowsCheckin;
      const res = await request('GET', authData.authToken);
      if (res.ok && (site === 'xingchi' || typeof res.data.can_checkin === 'boolean')) checkinDetail = res.data;
      if (res.needRefresh && (!authData.refreshToken || config.lastCheckinStatus === 'no_token')) hasAuth = false;
    } catch (_) {}
  }
  return { config, hasAuth, user: authData?.user, checkinDetail, todayDate: getCheckinDate(site) };
}
