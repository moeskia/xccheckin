const THEME_STORAGE_KEY = 'xccheckin_theme';
const THEME_CYCLE = ['system', 'light', 'dark'];
const THEME_LABELS = {
  system: '主题：跟随系统',
  light: '主题：浅色模式',
  dark: '主题：深色模式'
};
const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');

function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return THEME_CYCLE.includes(saved) ? saved : 'system';
  } catch (_) {
    return 'system';
  }
}

function resolveTheme(mode) {
  if (mode === 'light' || mode === 'dark') return mode;
  return systemThemeQuery.matches ? 'dark' : 'light';
}

function applyThemeToRoot(mode) {
  document.documentElement.dataset.theme = mode;
  document.documentElement.dataset.resolvedTheme = resolveTheme(mode);
}

// 同步提前应用已保存的主题，避免打开弹窗时发生闪烁。
let currentThemeMode = getSavedTheme();
applyThemeToRoot(currentThemeMode);

document.addEventListener('DOMContentLoaded', () => {
  const ICON_CACHE_KEY = 'siteIconsCache';
  const ICON_CACHE_TTL = 24 * 60 * 60 * 1000;

  const SITES = {
    xingchi: {
      key: 'xingchi',
      name: '星驰API',
      period: '今日',
      defaultAvatar: '星',
      actionLabel: '签到',
      doneLabel: '已签到',
      doingLabel: '签到中...',
      openLabel: '前往控制台',
      origin: 'https://xingchiapi.com',
      url: 'https://xingchiapi.com/dashboard'
    },
    chatflows: {
      key: 'chatflows',
      name: 'Chatflows AI',
      period: '本轮',
      defaultAvatar: 'C',
      actionLabel: '签到',
      doneLabel: '已签到',
      doingLabel: '签到中...',
      openLabel: '打开签到页',
      origin: 'https://ai.chatflowsai.com',
      url: 'https://ai.chatflowsai.com/checkin/'
    },
    omniai: {
      key: 'omniai',
      name: 'OmniAI',
      period: '今日',
      defaultAvatar: 'O',
      actionLabel: '签到',
      doneLabel: '已签到',
      doingLabel: '签到中...',
      openLabel: '打开签到页',
      origin: 'https://sub.omniai.cc',
      url: 'https://sub.omniai.cc/checkin/'
    },
    openminds: {
      key: 'openminds',
      name: 'OpenMinds',
      period: '今日',
      defaultAvatar: 'M',
      actionLabel: '领取',
      doneLabel: '已领取',
      doingLabel: '领取中...',
      openLabel: '打开领取页',
      origin: 'https://openminds.one',
      url: 'https://openminds.one/claim/'
    },
    apifuli: {
      key: 'apifuli',
      name: 'AI福利站',
      period: '今日',
      defaultAvatar: '福',
      actionLabel: '签到',
      doneLabel: '已签到',
      doingLabel: '签到中...',
      openLabel: '打开签到页',
      origin: 'https://apifuli.com',
      url: 'https://apifuli.com/checkin'
    },
    apikeycasa: {
      key: 'apikeycasa',
      name: 'APIKey.Casa',
      period: '今日',
      defaultAvatar: 'A',
      actionLabel: '签到',
      doneLabel: '已签到',
      doingLabel: '签到中...',
      openLabel: '打开签到页',
      origin: 'https://apikey.casa',
      url: 'https://apikey.casa/redeem'
    }
  };
  const SITE_KEYS = Object.keys(SITES);

  const mainView = document.getElementById('mainView');
  const settingsView = document.getElementById('settingsView');
  const openSettingsBtn = document.getElementById('openSettingsBtn');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const refreshAllBtn = document.getElementById('refreshAllBtn');
  const themeToggleBtn = document.getElementById('themeToggleBtn');
  const themeSegmented = document.getElementById('themeSegmented');

  const summaryDot = document.getElementById('summaryDot');
  const summaryTitle = document.getElementById('summaryTitle');
  const summarySub = document.getElementById('summarySub');
  const summaryProgressFill = document.getElementById('summaryProgressFill');
  const checkinAllBtn = document.getElementById('checkinAllBtn');
  const checkinAllBtnText = checkinAllBtn.querySelector('.btn-text');
  const checkinAllSpinner = document.getElementById('checkinAllSpinner');
  const lastCheckText = document.getElementById('lastCheckText');

  const autoStartupToggle = document.getElementById('autoStartupToggle');
  const notificationToggle = document.getElementById('notificationToggle');
  const dailyAlarmToggle = document.getElementById('dailyAlarmToggle');

  const version = chrome.runtime.getManifest().version;
  document.getElementById('versionBadge').textContent = `v${version}`;
  document.getElementById('settingsVersionText').textContent = `v${version}`;

  const siteElements = Object.fromEntries(
    SITE_KEYS.map((key) => {
      const card = document.querySelector(`.site-card[data-site="${key}"]`);
      const row = card.querySelector('.site-row');
      const checkinBtn = document.getElementById(`${key}CheckinBtn`);
      const copyBtn = document.getElementById(`${key}CopyBtn`);
      return [
        key,
        {
          card,
          row,
          avatar: document.getElementById(`${key}Avatar`),
          avatarFallback: document.getElementById(`${key}AvatarFallback`),
          avatarImg: document.getElementById(`${key}AvatarImg`),
          summary: document.getElementById(`${key}Summary`),
          account: document.getElementById(`${key}Account`),
          pill: document.getElementById(`${key}Pill`),
          desc: document.getElementById(`${key}Desc`),
          authBanner: document.getElementById(`${key}AuthBanner`),
          checkinBtn,
          checkinBtnText: checkinBtn.querySelector('.btn-text'),
          spinner: document.getElementById(`${key}Spinner`),
          openBtn: document.getElementById(`${key}OpenBtn`),
          copyBtn,
          copyBtnText: copyBtn.querySelector('.copy-text')
        }
      ];
    })
  );

  const xingchiStatsEls = {
    totalCount: document.getElementById('xingchiTotalCount'),
    dailyAmount: document.getElementById('xingchiDailyAmount'),
    totalAmount: document.getElementById('xingchiTotalAmount')
  };

  const chatflowsStatsEls = {
    balance: document.getElementById('chatflowsBalance'),
    nextReset: document.getElementById('chatflowsNextReset')
  };

  const omniaiStatsEls = {
    monthCount: document.getElementById('omniaiMonthCount'),
    streak: document.getElementById('omniaiStreak'),
    amount: document.getElementById('omniaiAmount')
  };

  const openmindsStatsEls = {
    target: document.getElementById('openmindsTarget'),
    balance: document.getElementById('openmindsBalance'),
    available: document.getElementById('openmindsAvailable')
  };

  const apifuliLastCheckEl = document.getElementById('apifuliLastCheck');
  const apikeycasaLastCheckEl = document.getElementById('apikeycasaLastCheck');

  const siteStates = {};
  const siteRequestTokens = Object.fromEntries(SITE_KEYS.map((key) => [key, 0]));
  const pendingCheckins = new Set();
  const expandedSites = new Set();
  const userToggledExpand = new Set();
  const copyTimers = new Map();
  let isCheckingAll = false;

  function syncThemeUI(mode) {
    currentThemeMode = THEME_CYCLE.includes(mode) ? mode : 'system';
    applyThemeToRoot(currentThemeMode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, currentThemeMode);
    } catch (_) {}

    themeToggleBtn.title = THEME_LABELS[currentThemeMode];
    themeToggleBtn.setAttribute('aria-label', THEME_LABELS[currentThemeMode]);
    themeToggleBtn.querySelectorAll('.theme-icon').forEach((icon) => {
      icon.classList.toggle('hidden', !icon.classList.contains(`theme-icon-${currentThemeMode}`));
    });

    themeSegmented.querySelectorAll('.seg-btn').forEach((btn) => {
      const active = btn.dataset.themeValue === currentThemeMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }

  function sendMessage(message) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response || null);
      });
    });
  }

  const DEFAULT_CONFIG = {
    autoCheckinOnStartup: true,
    enableNotification: true,
    dailyAlarmEnabled: true
  };

  const configToggles = [
    { el: autoStartupToggle, key: 'autoCheckinOnStartup' },
    { el: notificationToggle, key: 'enableNotification' },
    { el: dailyAlarmToggle, key: 'dailyAlarmEnabled' }
  ];

  let savedConfig = { ...DEFAULT_CONFIG };
  let configInitialized = false;
  let configRevision = 0;
  let configSaving = false;

  function renderConfigControls() {
    for (const { el, key } of configToggles) {
      el.checked = !!savedConfig[key];
      el.disabled = !configInitialized || configSaving;
    }
  }

  async function saveConfigValue(key, value) {
    if (!configInitialized || configSaving) return;
    configSaving = true;
    for (const { el } of configToggles) el.disabled = true;
    const saveRevision = configRevision;
    try {
      const response = await sendMessage({ type: 'UPDATE_CONFIG', payload: { [key]: value } });
      if (response?.success && response.config && configRevision === saveRevision) {
        savedConfig = { ...DEFAULT_CONFIG, ...response.config };
        configRevision += 1;
      }
    } catch (_) {
    } finally {
      configSaving = false;
      renderConfigControls();
    }
  }

  function formatTime(timestamp) {
    if (!timestamp) return null;
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return null;
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${m}-${d} ${hh}:${mm}`;
  }

  function formatAmount(num) {
    if (num === null || num === undefined) return '-';
    return Number(num).toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    });
  }

  function formatBeijingTime(value) {
    const reset = new Date(value ?? NaN);
    if (Number.isNaN(reset.getTime())) return '-';
    return reset.toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
  }

  function setCardExpanded(siteKey, expanded) {
    const els = siteElements[siteKey];
    if (expanded) {
      expandedSites.add(siteKey);
    } else {
      expandedSites.delete(siteKey);
    }
    els.card.classList.toggle('is-expanded', expanded);
    els.row.setAttribute('aria-expanded', String(expanded));
  }

  function deriveSiteStatus(siteKey, data) {
    if (!data?.config) {
      return { loaded: false, failed: true };
    }
    const { config, hasAuth, user, checkinDetail, todayDate } = data;
    const isCurrent = config.lastCheckinDate === todayDate;
    const isRecorded = isCurrent && (config.lastCheckinStatus === 'success' || config.lastCheckinStatus === 'already');
    let checked = isRecorded || checkinDetail?.claimed_today === true;
    if (siteKey === 'chatflows' && checkinDetail) checked = checkinDetail.can_checkin === false;
    if (siteKey === 'omniai' && typeof checkinDetail?.checked_in === 'boolean') checked = checkinDetail.checked_in;
    if (siteKey === 'openminds' && typeof checkinDetail?.claimed_today === 'boolean') checked = checkinDetail.claimed_today;
    if (siteKey === 'apifuli' && typeof checkinDetail?.checked_in === 'boolean') checked = checkinDetail.checked_in;
    if (siteKey === 'apikeycasa' && typeof checkinDetail?.checked_in === 'boolean') checked = checkinDetail.checked_in;
    const disabled = checkinDetail
      ? checkinDetail.enabled === false
      : isCurrent && config.lastCheckinStatus === 'disabled';
    const unavailable = siteKey === 'omniai' && checkinDetail?.can_checkin === false && !checked;
    let balanceFull = false;
    if (siteKey === 'openminds') {
      if (checkinDetail && checkinDetail.available != null) {
        const available = Number(checkinDetail.available);
        balanceFull = !checked && Number.isFinite(available) && available < 0.01;
      } else if (!checked && isCurrent && config.lastCheckinStatus === 'pending') {
        balanceFull = true;
      }
    }
    const hasError = hasAuth && !disabled && !checked && config.lastCheckinStatus === 'error';
    const checkable = Boolean(hasAuth && !disabled && !checked && !unavailable && !balanceFull);

    return {
      loaded: true,
      failed: false,
      config,
      hasAuth: Boolean(hasAuth),
      user: user || {},
      checkinDetail,
      isRecorded,
      checked,
      disabled,
      unavailable,
      balanceFull,
      hasError,
      checkable
    };
  }

  function buildCompactSummary(siteKey, accountName, state) {
    const { hasAuth, checkinDetail, config, checked, hasError } = state;
    if (!hasAuth) {
      return '未检测到登录凭据 · 点击右侧去登录';
    }
    if (hasError) {
      return `${accountName} · ${config.lastCheckinMsg || '请求遇到错误'}`;
    }

    const parts = [accountName];
    if (siteKey === 'xingchi' && checkinDetail) {
      if (checkinDetail.total_count != null) parts.push(`累计 ${checkinDetail.total_count} 次`);
      if (checkinDetail.total_amount != null) parts.push(`额度 ${formatAmount(checkinDetail.total_amount)}`);
    } else if (siteKey === 'chatflows' && checkinDetail) {
      if (checkinDetail.balance != null) parts.push(`当前额度 ${formatAmount(checkinDetail.balance)}`);
    } else if (siteKey === 'omniai' && checkinDetail) {
      if (checkinDetail.streak != null) parts.push(`连签 ${checkinDetail.streak} 天`);
      if (checkinDetail.amount != null) parts.push(`今日 $${formatAmount(checkinDetail.amount)}`);
    } else if (siteKey === 'openminds' && checkinDetail) {
      if (checkinDetail.balance != null) parts.push(`余额 $${formatAmount(checkinDetail.balance)}`);
      if (checkinDetail.available != null) parts.push(`可领 $${formatAmount(checkinDetail.available)}`);
    } else if (siteKey === 'apifuli' || siteKey === 'apikeycasa') {
      if (checked && config.lastCheckinMsg) parts.push(config.lastCheckinMsg);
      else parts.push('每日 00:00 重置');
    }
    return parts.join(' · ');
  }

  function renderSiteCard(siteKey) {
    const site = SITES[siteKey];
    const els = siteElements[siteKey];
    const state = siteStates[siteKey];
    const checkingIn = pendingCheckins.has(siteKey);

    if (!state) {
      els.card.classList.add('is-loading');
      els.card.classList.remove('has-error', 'needs-auth');
      els.pill.className = 'status-pill status-loading';
      els.pill.textContent = '检测中';
      els.summary.innerHTML = '<span class="skeleton-line"></span>';
      els.desc.textContent = '正在获取签到信息...';
      els.copyBtn.classList.add('hidden');
      els.checkinBtn.disabled = true;
      els.checkinBtn.className = 'btn btn-primary btn-xs';
      els.checkinBtnText.textContent = site.actionLabel;
      els.spinner.classList.add('hidden');
      return;
    }

    els.card.classList.remove('is-loading');

    if (state.failed) {
      els.card.classList.add('has-error');
      els.card.classList.remove('needs-auth');
      els.avatarFallback.textContent = site.defaultAvatar;
      els.avatar.classList.remove('is-unauth');
      els.account.textContent = '后台服务未响应';
      els.pill.className = 'status-pill status-danger';
      els.pill.textContent = '状态不可用';
      els.summary.textContent = '后台服务未响应 · 点击展开查看详情';
      els.desc.textContent = '后台服务尚未就绪，请点击右上角刷新重试';
      els.authBanner.classList.add('hidden');
      els.copyBtn.classList.remove('hidden');
      els.checkinBtn.disabled = true;
      els.checkinBtn.className = 'btn btn-primary btn-xs';
      els.checkinBtnText.textContent = site.actionLabel;
      els.spinner.classList.add('hidden');
      els.openBtn.title = site.openLabel;
      if (!userToggledExpand.has(siteKey)) {
        setCardExpanded(siteKey, true);
      }
      return;
    }

    const { config, hasAuth, user, checkinDetail, isRecorded, checked, disabled, unavailable, balanceFull, hasError } = state;
    const accountName = hasAuth
      ? (user.display_name || user.username || user.email || `${site.name} 用户`)
      : '未登录';

    if (hasAuth) {
      const extra = user.email && user.email !== accountName
        ? ` · ${user.email}`
        : user.role
          ? ` · 角色 ${user.role}`
          : '';
      els.avatarFallback.textContent = (accountName[0] || site.defaultAvatar).toUpperCase();
      els.avatar.classList.remove('is-unauth');
      els.account.textContent = `${accountName}${extra}`;
      els.authBanner.classList.add('hidden');
      els.openBtn.title = site.openLabel;
      els.card.classList.remove('needs-auth');
    } else {
      els.avatarFallback.textContent = site.defaultAvatar;
      els.avatar.classList.add('is-unauth');
      els.account.textContent = '未登录 · 请同步站点凭据';
      els.authBanner.classList.remove('hidden');
      els.openBtn.title = '前往登录';
      els.card.classList.add('needs-auth');
    }

    els.pill.className = 'status-pill';
    let btnClass = 'btn btn-xs btn-primary';
    let btnLabel = site.actionLabel;
    let isErrorState = false;

    if (siteKey === 'openminds') {
      if (!hasAuth) {
        els.pill.classList.add('status-warning');
        els.pill.textContent = '未登录';
        els.desc.textContent = '登录该站点后将自动同步并执行额度领取';
        btnClass = 'btn btn-xs btn-warn-soft';
        btnLabel = '去登录';
      } else if (disabled) {
        els.pill.classList.add('status-warning');
        els.pill.textContent = '暂不可领';
        els.desc.textContent = `${site.name} 每日额度领取已暂停`;
        btnClass = 'btn btn-xs btn-done';
        btnLabel = '已暂停';
      } else if (checked) {
        els.pill.classList.add('status-success');
        els.pill.textContent = `${site.period}已领取`;
        els.desc.textContent = isRecorded ? config.lastCheckinMsg : `${site.period}额度已领取`;
        btnClass = 'btn btn-xs btn-done';
        btnLabel = site.doneLabel;
      } else if (balanceFull) {
        els.pill.classList.add('status-warning');
        els.pill.textContent = '余额已满';
        els.desc.textContent = '当前额度已满，稍后自动检查领取';
        btnClass = 'btn btn-xs btn-done';
        btnLabel = '已满额';
      } else if (!checkinDetail && config.lastCheckinStatus === 'no_token') {
        els.pill.classList.add('status-warning');
        els.pill.textContent = '凭据过期';
        els.desc.textContent = config.lastCheckinMsg || '请重新登录以刷新凭据';
        btnClass = 'btn btn-xs btn-warn-soft';
        btnLabel = '重试';
      } else if (hasError) {
        isErrorState = true;
        els.pill.classList.add('status-danger');
        els.pill.textContent = '领取失败';
        els.desc.textContent = config.lastCheckinMsg || '领取请求遇到错误，请点击重试';
        btnClass = 'btn btn-xs btn-danger-soft';
        btnLabel = '重试';
      } else {
        els.pill.classList.add('status-warning');
        els.pill.textContent = `${site.period}待领取`;
        els.desc.textContent = '点击领取每日可用额度';
      }
    } else if (!hasAuth) {
      els.pill.classList.add('status-warning');
      els.pill.textContent = '未登录';
      els.desc.textContent = '登录该站点后将自动同步并执行签到';
      btnClass = 'btn btn-xs btn-warn-soft';
      btnLabel = '去登录';
    } else if (disabled) {
      els.pill.classList.add('status-warning');
      els.pill.textContent = '未开启';
      els.desc.textContent = `${site.name} 当前未开启每日签到功能`;
      btnClass = 'btn btn-xs btn-done';
      btnLabel = '未开启';
    } else if (checked) {
      els.pill.classList.add('status-success');
      els.pill.textContent = `${site.period}已签到`;
      els.desc.textContent = isRecorded ? config.lastCheckinMsg : `${site.period}签到已完成`;
      btnClass = 'btn btn-xs btn-done';
      btnLabel = site.doneLabel;
    } else if (unavailable) {
      els.pill.classList.add('status-warning');
      els.pill.textContent = '暂不可签';
      els.desc.textContent = '当前暂不可签到，请打开签到页查看详情';
      btnClass = 'btn btn-xs btn-done';
      btnLabel = '不可签';
    } else if (!checkinDetail && config.lastCheckinStatus === 'no_token') {
      els.pill.classList.add('status-warning');
      els.pill.textContent = '凭据过期';
      els.desc.textContent = config.lastCheckinMsg || '请重新登录以刷新凭据';
      btnClass = 'btn btn-xs btn-warn-soft';
      btnLabel = '去刷新';
    } else if (hasError) {
      isErrorState = true;
      els.pill.classList.add('status-danger');
      els.pill.textContent = '签到失败';
      els.desc.textContent = config.lastCheckinMsg || '签到请求遇到错误，请点击重试';
      btnClass = 'btn btn-xs btn-danger-soft';
      btnLabel = '重试';
    } else {
      els.pill.classList.add('status-warning');
      els.pill.textContent = `${site.period}待签到`;
      els.desc.textContent = '点击立即签到领取当前周期奖励';
    }

    els.card.classList.toggle('has-error', isErrorState);
    els.copyBtn.classList.toggle('hidden', !isErrorState);
    els.summary.textContent = buildCompactSummary(siteKey, accountName, state);

    if (siteKey === 'xingchi') {
      xingchiStatsEls.totalCount.textContent = checkinDetail?.total_count == null ? '-' : `${checkinDetail.total_count} 次`;
      xingchiStatsEls.dailyAmount.textContent = formatAmount(checkinDetail?.amount);
      xingchiStatsEls.totalAmount.textContent = formatAmount(checkinDetail?.total_amount);
    } else if (siteKey === 'chatflows') {
      chatflowsStatsEls.balance.textContent = formatAmount(checkinDetail?.balance);
      chatflowsStatsEls.nextReset.textContent = formatBeijingTime(checkinDetail?.next_reset_at);
    } else if (siteKey === 'omniai') {
      omniaiStatsEls.monthCount.textContent = checkinDetail?.month_count == null ? '-' : `${checkinDetail.month_count} 次`;
      omniaiStatsEls.streak.textContent = checkinDetail?.streak == null ? '-' : `${checkinDetail.streak} 天`;
      omniaiStatsEls.amount.textContent = checkinDetail?.amount == null ? '-' : `$${formatAmount(checkinDetail.amount)}`;
    } else if (siteKey === 'openminds') {
      openmindsStatsEls.target.textContent = checkinDetail?.target_usd == null ? '-' : `$${formatAmount(checkinDetail.target_usd)}`;
      openmindsStatsEls.balance.textContent = checkinDetail?.balance == null ? '-' : `$${formatAmount(checkinDetail.balance)}`;
      openmindsStatsEls.available.textContent = checkinDetail?.available == null ? '-' : `$${formatAmount(checkinDetail.available)}`;
    } else if (siteKey === 'apifuli') {
      apifuliLastCheckEl.textContent = formatTime(config.lastCheckinTime) || '-';
    } else if (siteKey === 'apikeycasa') {
      apikeycasaLastCheckEl.textContent = formatTime(config.lastCheckinTime) || '-';
    }

    const canOpenLogin = !hasAuth;
    const isBlockedAction = hasAuth && (disabled || unavailable || balanceFull);
    els.checkinBtn.className = btnClass;
    els.checkinBtn.disabled = checkingIn || (!canOpenLogin && isBlockedAction);
    els.spinner.classList.toggle('hidden', !checkingIn);
    els.checkinBtnText.textContent = checkingIn ? site.doingLabel : btnLabel;

    // 异常站点自动展开，正常站点保持收起（尊重用户手动操作）
    if (!userToggledExpand.has(siteKey)) {
      setCardExpanded(siteKey, isErrorState);
    }
  }

  function renderSummaryAndFooter() {
    const loadedStates = SITE_KEYS.map((key) => siteStates[key]).filter(Boolean);
    if (loadedStates.length < SITE_KEYS.length) {
      summaryDot.className = 'summary-dot';
      summaryTitle.textContent = '正在检测站点状态...';
      summarySub.textContent = '同步各站点凭据与当前周期进度';
      summaryProgressFill.className = 'progress-fill';
      summaryProgressFill.style.width = `${Math.round((loadedStates.length / SITE_KEYS.length) * 100)}%`;
      checkinAllBtn.disabled = true;
      checkinAllBtn.className = 'btn btn-primary btn-compact';
      checkinAllBtnText.textContent = '一键全部签到';
      checkinAllSpinner.classList.add('hidden');
      return;
    }

    const total = SITE_KEYS.length;
    const validStates = loadedStates.filter((s) => !s.failed);
    const checkedCount = validStates.filter((s) => s.checked).length;
    const checkableKeys = SITE_KEYS.filter((key) => siteStates[key]?.checkable);
    const unauthCount = validStates.filter((s) => !s.hasAuth).length;
    const errorCount = validStates.filter((s) => s.hasError).length;
    const failedCount = loadedStates.filter((s) => s.failed).length;
    const percent = Math.round((checkedCount / total) * 100);

    summaryDot.className = 'summary-dot';
    summaryProgressFill.className = 'progress-fill';
    summaryProgressFill.style.width = `${percent}%`;
    checkinAllSpinner.classList.toggle('hidden', !isCheckingAll);

    if (isCheckingAll) {
      summaryDot.classList.add('is-pending');
      summaryProgressFill.classList.add('is-pending');
      summaryTitle.textContent = '正在执行批量签到...';
      summarySub.textContent = `正在处理 ${pendingCheckins.size} 个待签站点`;
      checkinAllBtn.className = 'btn btn-primary btn-compact';
      checkinAllBtn.disabled = true;
      checkinAllBtnText.textContent = '签到中...';
    } else if (failedCount === total) {
      summaryDot.classList.add('is-error');
      summaryProgressFill.classList.add('is-error');
      summaryTitle.textContent = '后台服务暂不可用';
      summarySub.textContent = '请点击右上角刷新重试';
      checkinAllBtn.className = 'btn btn-done btn-compact';
      checkinAllBtn.disabled = true;
      checkinAllBtnText.textContent = '无法签到';
    } else if (checkedCount === total) {
      summaryDot.classList.add('is-done');
      summaryProgressFill.classList.add('is-done');
      summaryTitle.textContent = `今日已完成 ${checkedCount}/${total}`;
      summarySub.textContent = '所有站点均已完成签到';
      checkinAllBtn.className = 'btn btn-done btn-compact';
      checkinAllBtn.disabled = true;
      checkinAllBtnText.textContent = '已全部完成';
    } else if (checkableKeys.length > 0) {
      const tone = errorCount > 0 ? 'is-error' : 'is-pending';
      summaryDot.classList.add(tone);
      summaryProgressFill.classList.add(tone);
      summaryTitle.textContent = `今日已完成 ${checkedCount}/${total}`;
      const hints = [`${checkableKeys.length} 个可签到`];
      if (errorCount > 0) hints.push(`${errorCount} 个异常`);
      if (unauthCount > 0) hints.push(`${unauthCount} 个未登录`);
      summarySub.textContent = hints.join(' · ');
      checkinAllBtn.className = 'btn btn-primary btn-compact';
      checkinAllBtn.disabled = false;
      checkinAllBtnText.textContent = '一键全部签到';
    } else {
      const tone = errorCount > 0 ? 'is-error' : 'is-pending';
      summaryDot.classList.add(tone);
      summaryProgressFill.classList.add(tone);
      summaryTitle.textContent = `今日已完成 ${checkedCount}/${total}`;
      summarySub.textContent = unauthCount > 0
        ? `${unauthCount} 个站点需登录后同步凭据`
        : '当前无可执行的签到任务';
      checkinAllBtn.className = 'btn btn-done btn-compact';
      checkinAllBtn.disabled = true;
      checkinAllBtnText.textContent = '暂无可签';
    }

    const latestTime = validStates.reduce((max, s) => {
      const t = s.config.lastCheckinTime || 0;
      return t > max ? t : max;
    }, 0);
    const formatted = formatTime(latestTime);
    lastCheckText.textContent = formatted ? `最近检查 ${formatted}` : '尚未执行检查';
  }

  function isSafeIconUrl(rawUrl, origin) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (/^data:image\/(png|jpe?g|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/i.test(trimmed)) {
      return trimmed;
    }
    try {
      const resolved = new URL(trimmed, origin);
      return resolved.protocol === 'https:' ? resolved.href : null;
    } catch (_) {
      return null;
    }
  }

  async function fetchSiteIconUrl(siteKey) {
    const { origin } = SITES[siteKey];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${origin}/`, {
        signal: controller.signal,
        cache: 'no-cache'
      });
      if (res.ok) {
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const linkEls = doc.querySelectorAll('link[rel]');
        const candidates = [];
        for (const el of linkEls) {
          const rel = (el.getAttribute('rel') || '').toLowerCase();
          const href = el.getAttribute('href');
          if (!href) continue;
          if (rel.split(/\s+/).includes('icon')) {
            candidates.unshift(href);
          } else if (rel.includes('apple-touch-icon')) {
            candidates.push(href);
          }
        }
        for (const href of candidates) {
          const safeUrl = isSafeIconUrl(href, origin);
          if (safeUrl) return safeUrl;
        }
      }
      const favRes = await fetch(`${origin}/favicon.ico`, {
        method: 'HEAD',
        signal: controller.signal
      });
      const contentType = (favRes.headers.get('content-type') || '').toLowerCase();
      if (favRes.ok && contentType.startsWith('image/')) {
        return `${origin}/favicon.ico`;
      }
    } catch (_) {
      // 网络失败时保留本地字母头像兜底
    } finally {
      clearTimeout(timer);
    }
    return null;
  }

  function showFallbackAvatar(siteKey) {
    const els = siteElements[siteKey];
    els.avatarImg.classList.add('hidden');
    els.avatarFallback.classList.remove('hidden');
    els.avatar.classList.remove('has-icon');
  }

  function applySiteIcon(siteKey, src) {
    if (!src) {
      showFallbackAvatar(siteKey);
      return;
    }
    const els = siteElements[siteKey];
    if (els.avatarImg.getAttribute('src') === src && els.avatar.classList.contains('has-icon')) {
      return;
    }
    els.avatarImg.src = src;
  }

  async function loadSiteIcons(forceRefresh = false) {
    let cache = {};
    try {
      const stored = await chrome.storage.local.get(ICON_CACHE_KEY);
      cache = stored?.[ICON_CACHE_KEY] || {};
    } catch (_) {}

    const now = Date.now();
    const toFetch = [];
    for (const key of SITE_KEYS) {
      const entry = cache[key];
      if (entry?.src) {
        applySiteIcon(key, entry.src);
      }
      const isFresh = entry?.src && (now - (entry.updatedAt || 0) < ICON_CACHE_TTL);
      if (forceRefresh || !isFresh) {
        toFetch.push(key);
      }
    }

    if (toFetch.length === 0) return;

    const nextCache = { ...cache };
    let changed = false;
    await Promise.all(
      toFetch.map(async (key) => {
        const iconUrl = await fetchSiteIconUrl(key);
        if (!iconUrl) return;
        applySiteIcon(key, iconUrl);
        nextCache[key] = { src: iconUrl, updatedAt: Date.now() };
        changed = true;
      })
    );

    if (changed) {
      chrome.storage.local.set({ [ICON_CACHE_KEY]: nextCache }).catch(() => {});
    }
  }

  async function loadSiteStatus(siteKey) {
    const token = ++siteRequestTokens[siteKey];
    const response = await sendMessage({ type: 'GET_STATUS_INFO', site: siteKey });
    if (token !== siteRequestTokens[siteKey]) return;
    siteStates[siteKey] = deriveSiteStatus(siteKey, response);
    renderSiteCard(siteKey);
    renderSummaryAndFooter();
  }

  async function loadAllSites() {
    refreshAllBtn.classList.add('is-spinning');
    try {
      await Promise.all(SITE_KEYS.map((key) => loadSiteStatus(key)));
    } finally {
      setTimeout(() => {
        refreshAllBtn.classList.remove('is-spinning');
      }, 220);
    }
  }

  async function triggerSingleCheckin(siteKey) {
    if (pendingCheckins.has(siteKey)) return;
    pendingCheckins.add(siteKey);
    renderSiteCard(siteKey);
    renderSummaryAndFooter();

    await sendMessage({ type: 'TRIGGER_CHECKIN', site: siteKey });
    pendingCheckins.delete(siteKey);
    await loadSiteStatus(siteKey);
  }

  async function triggerAllCheckins() {
    const targets = SITE_KEYS.filter((key) => siteStates[key]?.checkable && !pendingCheckins.has(key));
    if (targets.length === 0 || isCheckingAll) return;

    isCheckingAll = true;
    targets.forEach((key) => pendingCheckins.add(key));
    targets.forEach((key) => renderSiteCard(key));
    renderSummaryAndFooter();

    try {
      await Promise.all(
        targets.map(async (key) => {
          await sendMessage({ type: 'TRIGGER_CHECKIN', site: key });
          pendingCheckins.delete(key);
          await loadSiteStatus(key);
        })
      );
    } finally {
      isCheckingAll = false;
      renderSummaryAndFooter();
    }
  }

  async function copyErrorMessage(siteKey) {
    const site = SITES[siteKey];
    const els = siteElements[siteKey];
    const text = `[${site.name}] ${els.desc.textContent}`;
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch (_) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch (_) {}
      textarea.remove();
    }
    if (!copied) return;

    clearTimeout(copyTimers.get(siteKey));
    els.copyBtn.classList.add('is-copied');
    els.copyBtnText.textContent = '已复制';
    copyTimers.set(siteKey, setTimeout(() => {
      els.copyBtn.classList.remove('is-copied');
      els.copyBtnText.textContent = '复制错误';
    }, 1500));
  }

  function switchView(showSettings) {
    mainView.classList.toggle('hidden', showSettings);
    settingsView.classList.toggle('hidden', !showSettings);
    settingsView.setAttribute('aria-hidden', String(!showSettings));
  }

  // 事件绑定
  SITE_KEYS.forEach((key) => {
    const els = siteElements[key];
    els.avatarImg.addEventListener('load', () => {
      els.avatarImg.classList.remove('hidden');
      els.avatarFallback.classList.add('hidden');
      els.avatar.classList.add('has-icon');
    });
    els.avatarImg.addEventListener('error', () => {
      showFallbackAvatar(key);
    });

    const toggleExpand = () => {
      userToggledExpand.add(key);
      setCardExpanded(key, !expandedSites.has(key));
    };

    els.row.addEventListener('click', (e) => {
      if (e.target.closest('button, a')) return;
      toggleExpand();
    });

    els.row.addEventListener('keydown', (e) => {
      if (e.target.closest('button, a')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleExpand();
      }
    });

    els.checkinBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const state = siteStates[key];
      if (state && !state.hasAuth) {
        chrome.tabs.create({ url: SITES[key].url });
        return;
      }
      triggerSingleCheckin(key);
    });

    els.openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.tabs.create({ url: SITES[key].url });
    });

    els.copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      copyErrorMessage(key);
    });
  });

  themeToggleBtn.addEventListener('click', () => {
    const nextIndex = (THEME_CYCLE.indexOf(currentThemeMode) + 1) % THEME_CYCLE.length;
    syncThemeUI(THEME_CYCLE[nextIndex]);
  });

  themeSegmented.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    syncThemeUI(btn.dataset.themeValue);
  });

  systemThemeQuery.addEventListener('change', () => {
    if (currentThemeMode === 'system') {
      applyThemeToRoot('system');
    }
  });

  checkinAllBtn.addEventListener('click', triggerAllCheckins);
  refreshAllBtn.addEventListener('click', () => {
    loadAllSites();
    loadSiteIcons(true);
  });
  openSettingsBtn.addEventListener('click', () => switchView(true));
  closeSettingsBtn.addEventListener('click', () => switchView(false));

  for (const { el, key } of configToggles) {
    el.addEventListener('change', () => {
      saveConfigValue(key, el.checked);
    });
  }

  renderConfigControls();
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes.config) return;
    savedConfig = { ...DEFAULT_CONFIG, ...changes.config.newValue };
    configRevision += 1;
    renderConfigControls();
  });
  const loadRevision = configRevision;
  chrome.storage.local.get('config').then((result) => {
    if (configRevision === loadRevision) savedConfig = { ...DEFAULT_CONFIG, ...result?.config };
  }).catch(() => {}).finally(() => {
    configInitialized = true;
    renderConfigControls();
  });
  syncThemeUI(currentThemeMode);
  loadSiteIcons(false);
  loadAllSites();
});
