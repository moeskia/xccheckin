const XINGCHI_ORIGIN = 'https://xingchiapi.com';
const CHATFLOWS_ORIGIN = 'https://ai.chatflowsai.com';
const OMNIAI_ORIGIN = 'https://sub.omniai.cc';
const OPENMINDS_ORIGIN = 'https://openminds.one';
const APIFULI_ORIGIN = 'https://apifuli.com';
const APIKEYCASA_ORIGIN = 'https://apikey.casa';
const BASE_URL = `${XINGCHI_ORIGIN}/api/v1`;
const ALARM_NAME = 'daily_checkin_alarm';
const SITES = {
  xingchi: { name: '星驰API', origin: XINGCHI_ORIGIN, authKey: 'authData', stateKey: 'xingchiCheckin' },
  chatflows: { name: 'Chatflows AI', origin: CHATFLOWS_ORIGIN, authKey: 'chatflowsAuthData', stateKey: 'chatflowsCheckin' },
  omniai: { name: 'OmniAI', origin: OMNIAI_ORIGIN, authKey: 'omniaiAuthData', stateKey: 'omniaiCheckin' },
  openminds: { name: 'OpenMinds', origin: OPENMINDS_ORIGIN, authKey: 'openmindsAuthData', stateKey: 'openmindsCheckin' },
  apifuli: { name: 'AI福利站', origin: APIFULI_ORIGIN, authKey: 'apifuliAuthData', stateKey: 'apifuliCheckin' },
  apikeycasa: { name: 'APIKey.Casa', origin: APIKEYCASA_ORIGIN, authKey: 'apikeycasaAuthData', stateKey: 'apikeycasaCheckin' }
};

const DEFAULT_CONFIG = {
  autoCheckinOnStartup: true,
  dailyAlarmEnabled: true,
  enableNotification: true
};

const DEFAULT_CHECKIN_STATE = {
  lastCheckinDate: '',
  lastCheckinStatus: 'none',
  lastCheckinMsg: '尚未执行签到',
  lastCheckinTime: null
};

const DONE_STATUSES = ['success', 'already', 'disabled'];
const authUpdates = new Map();
let configUpdates = Promise.resolve();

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

function updateConfig(newConfig) {
  const update = configUpdates.catch(() => {}).then(async () => {
    const config = await getConfig();
    const merged = { ...config, ...newConfig };
    await chrome.storage.local.set({ config: merged });
    return merged;
  });
  configUpdates = update;
  return update;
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
  const send = () => fetch(`${BASE_URL}/user/checkin`, {
    method,
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'X-User-UI-Request': '1'
    }
  });
  let res;
  if (method === 'POST') {
    const { pending } = await queueAuthUpdate('xingchi', async () => {
      const { authData: currentAuth } = await chrome.storage.local.get('authData');
      return { pending: currentAuth?.authToken === token ? send() : null };
    });
    if (!pending) return { cancelled: true };
    res = await pending;
  } else {
    res = await send();
  }
  if (res.status === 401) return { needRefresh: true };
  return parseResponse(res);
}

async function requestCheckin(site, method, token) {
  if (site === 'xingchi') return requestXingchiCheckin(method, token);

  if (site === 'apifuli' || site === 'apikeycasa') {
    const month = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 7);
    const query = site === 'apifuli' && method === 'GET' ? `?month=${month}&page=1&page_size=20&timezone=Asia%2FShanghai` : '';
    const send = () => fetch(`${SITES[site].origin}/api/v1/redeem/checkin${query}`, {
        method,
        redirect: 'error',
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-User-UI-Request': '1'
        }
      });
    let res;
    if (method === 'POST') {
      const { pending } = await queueAuthUpdate(site, async () => {
        const { [SITES[site].authKey]: currentAuth } = await chrome.storage.local.get(SITES[site].authKey);
        return { pending: currentAuth?.authToken === token ? send() : null };
      });
      if (!pending) return { cancelled: true };
      res = await pending;
    } else {
      res = await send();
    }
    if (res.status === 401) return { needRefresh: true };
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || typeof body !== 'object' || Array.isArray(body) || (Object.hasOwn(body, 'code') && body.code !== 0)) {
      return { ok: false, status: res.status, data: null, body: { message: `无法读取 ${SITES[site].name} 签到结果`, ...(body && typeof body === 'object' ? body : {}) } };
    }
    const data = body?.code === 0 ? body.data : body?.data && typeof body.data === 'object' ? body.data : body;
    const numericReward = (typeof data?.reward === 'number' || (typeof data?.reward === 'string' && data.reward.trim() !== '')) && Number.isFinite(Number(data.reward)) && Number(data.reward) >= 0;
    if (method === 'GET' && (typeof data?.checked_in !== 'boolean' || (site === 'apifuli' && typeof data?.enabled !== 'boolean') || (site === 'apikeycasa' && !numericReward))) {
      return { ok: false, status: res.status, data: null, body: { message: `无法读取 ${SITES[site].name} 签到状态` } };
    }
    if (method === 'POST' && site === 'apifuli' && body.code !== 0 && !numericReward) {
      return { ok: false, status: res.status, data: null, body: { message: `无法确认 ${SITES[site].name} 签到结果` } };
    }
    if (method === 'POST' && site === 'apikeycasa' && !numericReward) {
      return { ok: false, status: res.status, data: null, body: { message: `无法确认 ${SITES[site].name} 签到结果` } };
    }
    if (method === 'GET') {
      if (site === 'apikeycasa') data.enabled = Number(data.reward) > 0;
      data.can_checkin = data.enabled && !data.checked_in;
    }
    return { ok: true, status: res.status, data: data || {}, body: body || {} };
  }

  const { origin, authKey } = SITES[site];
  const path = site === 'openminds'
    ? (method === 'GET' ? '/claim/api/status' : '/claim/api/daily')
    : (method === 'GET' ? '/api/checkin/status' : '/api/checkin');
  const headers = { Authorization: `Bearer ${token}` };
  if (site === 'chatflows') headers['Content-Type'] = 'application/json';
  const send = () => fetch(`${origin}${path}`, {
    method,
    redirect: 'error',
    cache: 'no-store',
    headers
  });

  let res;
  if (method === 'POST') {
    const { pending } = await queueAuthUpdate(site, async () => {
      const { [authKey]: currentAuth } = await chrome.storage.local.get(authKey);
      // 只将校验和发出请求放进队列，等待响应期间仍可退出登录。
      return { pending: currentAuth?.authToken === token ? send() : null };
    });
    if (!pending) return { cancelled: true };
    res = await pending;
  } else {
    res = await send();
  }

  if (site === 'openminds') {
    if (res.status === 401) return { needRefresh: true };
    const body = await res.json().catch(() => null);
    const numeric = (value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value));
    const valid = body && !body.error && (method === 'GET'
      ? typeof body.enabled === 'boolean' && typeof body.claimed_today === 'boolean' && numeric(body.available)
      : numeric(body.amount) && Number(body.amount) >= 0);
    const ok = res.ok && Boolean(valid);
    const data = ok ? { ...body } : null;
    if (ok && method === 'GET') data.can_checkin = body.enabled && !body.claimed_today && Number(body.available) >= 0.01;
    return { ok, status: res.status, data, body: { message: body?.error || (res.ok && !valid ? '无法读取 OpenMinds 领取结果' : '') } };
  }

  const result = await parseResponse(res);
  if (result.status === 401 || result.body.code === 401) return { needRefresh: true };
  if (site === 'omniai' && (result.status === 403 || result.body.code === 403) && result.body.message === '每日签到已暂停') {
    return { ...result, disabled: true };
  }
  return result;
}

// 401 时刷新一次令牌后重试；返回 null 表示会话失效
async function requestWithRefresh(site, method, token) {
  let res = await requestCheckin(site, method, token);
  if (!res.needRefresh) return { res, token };
  console.log('[自动签到] 令牌过期，尝试刷新...');
  const refreshed = await refreshAuthToken(site, token);
  if (!refreshed) return null;
  res = await requestCheckin(site, method, refreshed);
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
    const save = () => chrome.storage.local.set({
      [stateKey]: {
        accountId,
        lastCheckinDate: done || (site === 'openminds' && status === 'pending') ? today : config.lastCheckinDate,
        lastCheckinStatus: status,
        lastCheckinMsg: msg,
        lastCheckinTime: Date.now()
      }
    });
    if (site === 'openminds') {
      const saved = await queueAuthUpdate(site, async () => {
        const { openmindsAuthData: currentAuth } = await chrome.storage.local.get('openmindsAuthData');
        if (currentAuth?.pageToken !== authData?.pageToken || currentAuth?.user?.id !== authData?.user?.id) return false;
        await save();
        return true;
      });
      if (!saved) return { success: false, status: 'cancelled', message: '登录会话已变更，本次领取已取消' };
    } else {
      await save();
    }
    if (notifyTitle && (isManual || status === 'success' || (!done && changed))) {
      showNotification(notifyTitle, msg, !done);
    }
    return { success: done, status, message: msg, ...extra };
  };

  try {
    if (site === 'openminds') return await doOpenmindsClaim(authData, finish);
    return await (site === 'xingchi' ? doXingchiCheckin(authData, finish) : doDailyCheckin(site, authData, finish));
  } catch (err) {
    console.warn(`[${name} 自动签到]`, err);
    const action = site === 'openminds' ? '领取' : '签到';
    const msg = `${action}请求异常：${err.message || err}`;
    return finish('error', msg, isManual ? `${name} ${action}失败` : null);
  }
}

async function doOpenmindsClaim(authData, finish) {
  if (!authData?.authToken) return finish('no_token', '请先登录 OpenMinds 主站以同步凭据', null);

  const expired = () => finish('no_token', '登录会话已过期，请重新登录 OpenMinds', 'OpenMinds 会话已失效');
  const already = () => finish('already', '今日每日额度已领取', null);
  const status = await requestWithRefresh('openminds', 'GET', authData.authToken);
  if (!status) return expired();
  if (!status.res.ok) {
    return finish('error', status.res.body.message || `获取领取状态失败（HTTP ${status.res.status}）`, 'OpenMinds 领取失败');
  }
  const detail = status.res.data;
  if (!detail.enabled) return finish('disabled', 'OpenMinds 当前暂停每日额度领取', null);
  if (detail.claimed_today) return already();
  if (!detail.can_checkin) return finish('pending', '余额已满，使用部分额度后将自动重试领取', null);

  const claim = await requestWithRefresh('openminds', 'POST', status.token);
  if (!claim) return expired();
  const { res } = claim;
  if (res.cancelled) return { success: false, status: 'cancelled', message: '登录会话已变更，本次领取已取消' };
  if (res.ok) {
    return finish('success', `每日额度领取成功，到账 $${Number(res.data.amount).toFixed(2)}！`, 'OpenMinds 领取成功');
  }
  if (res.status === 400 || res.status === 409) {
    const latest = await requestWithRefresh('openminds', 'GET', claim.token);
    if (latest?.res.ok && latest.res.data.claimed_today) return already();
  }
  return finish('error', res.body.message || `领取失败（HTTP ${res.status}）`, 'OpenMinds 领取失败');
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
  if (res.cancelled) return { success: false, status: 'cancelled', message: '登录会话已变更，本次签到已取消' };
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

async function doDailyCheckin(site, authData, finish) {
  const { name } = SITES[site];
  const isOmniai = site === 'omniai';
  const isApifuli = site === 'apifuli';
  const isApiKeyCasa = site === 'apikeycasa';
  if (!authData?.authToken) {
    return finish('no_token', `请先登录 ${name}`, null);
  }

  const expired = () => finish('no_token', `登录会话已过期，请重新登录 ${name}`, `${name} 会话已失效`);
  const failureTitle = `${name} 签到失败`;
  const already = () => finish('already', isOmniai || isApifuli || isApiKeyCasa ? '今日已签到' : '本轮已签到', `${name} 签到提醒`);
  const disabled = () => finish('disabled', `${name} 当前未开启每日签到功能`, null);
  const status = await requestWithRefresh(site, 'GET', authData.authToken);
  if (!status) return expired();
  if (status.res.disabled || ((isOmniai || isApifuli || isApiKeyCasa) && status.res.data?.enabled === false)) return disabled();
  if (!status.res.ok) {
    return finish('error', status.res.body.message || `获取签到状态失败（HTTP ${status.res.status}）`, failureTitle);
  }
  const { checked_in: checkedIn, can_checkin: canCheckin } = status.res.data;
  if (isOmniai || isApifuli || isApiKeyCasa ? checkedIn === true : canCheckin === false) return already();
  if (isOmniai && canCheckin === false) return finish('error', '当前暂不可签到，请打开 OmniAI 签到页查看', failureTitle);
  if (canCheckin !== true) {
    return finish('error', `无法读取 ${name} 签到状态`, failureTitle);
  }

  const claim = await requestWithRefresh(site, 'POST', status.token);
  if (!claim) return expired();
  const { res } = claim;
  if (res.cancelled) return { success: false, status: 'cancelled', message: '登录会话已变更，本次签到已取消' };
  if (res.disabled) return disabled();
  if (res.ok) {
    const amount = isApifuli || isApiKeyCasa ? res.data.reward : res.data.amount;
    const reward = isOmniai || isApiKeyCasa ? `$${amount} ${isApiKeyCasa ? '余额' : '调用额度'}` : `${amount} 额度`;
    const message = amount == null ? '签到成功！' : `签到成功，获得 ${reward}！`;
    return finish('success', message, `${name} 签到成功`);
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
    showNotification('API 签到助手已安装', '登录支持的站点即可开启每日自动签到');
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
      }, () => sendResponse({ success: false }));
      return true;
    }

    default:
      return false;
  }
});

async function syncAuthData(site, payload) {
  const { authKey } = SITES[site];
  if (!payload.authToken) {
    await chrome.storage.local.remove(authKey);
    return { success: true };
  }

  const { [authKey]: oldAuth = {} } = await chrome.storage.local.get(authKey);
  const samePageToken = payload.authToken === oldAuth.pageToken;
  const rotated = samePageToken && oldAuth.authToken !== payload.authToken;
  const sameAccount = payload.user?.id != null && payload.user.id === oldAuth.user?.id;
  const previous = sameAccount || samePageToken || payload.authToken === oldAuth.authToken ? oldAuth : {};
  const newAuth = {
    authToken: rotated ? oldAuth.authToken : payload.authToken,
    pageToken: payload.authToken,
    refreshToken: (rotated ? oldAuth.refreshToken : payload.refreshToken) || previous.refreshToken,
    user: payload.user || previous.user,
    expiresAt: (rotated ? oldAuth.expiresAt : payload.expiresAt) || previous.expiresAt,
    updatedAt: Date.now()
  };
  await chrome.storage.local.set({ [authKey]: newAuth });

  const inflight = inflightCheckins.get(site);
  if (inflight) inflight.then(() => runCheckin(site));
  else runCheckin(site);
  return {
    success: true,
    newerAuth: rotated ? { authToken: newAuth.authToken, refreshToken: newAuth.refreshToken, expiresAt: newAuth.expiresAt } : null
  };
}

async function getStatusInfo(site) {
  const { config, authData } = await getSiteContext(site);
  let hasAuth = Boolean(authData?.authToken);
  let checkinDetail = null;
  if (hasAuth) {
    try {
      const res = await requestCheckin(site, 'GET', authData.authToken);
      if (res.disabled) checkinDetail = { enabled: false };
      else if (res.ok && (site === 'xingchi' || typeof res.data.can_checkin === 'boolean')) checkinDetail = res.data;
      if (res.needRefresh && (!authData.refreshToken || config.lastCheckinStatus === 'no_token')) hasAuth = false;
    } catch (_) {}
  }
  return { config, hasAuth, user: authData?.user, checkinDetail, todayDate: getCheckinDate(site) };
}
