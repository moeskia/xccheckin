document.addEventListener('DOMContentLoaded', () => {
  const SITES = {
    xingchi: {
      key: 'xingchi',
      name: '星驰API',
      period: '今日',
      defaultAvatar: '星',
      openLabel: '前往控制台',
      url: 'https://xingchiapi.com/dashboard'
    },
    chatflows: {
      key: 'chatflows',
      name: 'Chatflows AI',
      period: '本轮',
      defaultAvatar: 'C',
      openLabel: '打开签到页',
      url: 'https://ai.chatflowsai.com/checkin/'
    },
    omniai: {
      name: 'OmniAI',
      period: '今日',
      defaultAvatar: 'O',
      openLabel: '打开签到页',
      url: 'https://sub.omniai.cc/checkin/'
    },
    openminds: {
      name: 'OpenMinds',
      period: '今日',
      defaultAvatar: 'M',
      openLabel: '打开领取页',
      url: 'https://openminds.one/claim/'
    },
    apifuli: {
      name: 'AI福利站',
      period: '今日',
      defaultAvatar: '福',
      openLabel: '打开签到页',
      url: 'https://apifuli.com/checkin'
    }
  };
  const SITE_KEYS = Object.keys(SITES);

  const mainView = document.getElementById('mainView');
  const settingsView = document.getElementById('settingsView');
  const openSettingsBtn = document.getElementById('openSettingsBtn');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const refreshAllBtn = document.getElementById('refreshAllBtn');

  const summaryDot = document.getElementById('summaryDot');
  const summaryTitle = document.getElementById('summaryTitle');
  const summarySub = document.getElementById('summarySub');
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
      const checkinBtn = document.getElementById(`${key}CheckinBtn`);
      return [
        key,
        {
          avatar: document.getElementById(`${key}Avatar`),
          account: document.getElementById(`${key}Account`),
          pill: document.getElementById(`${key}Pill`),
          desc: document.getElementById(`${key}Desc`),
          authBanner: document.getElementById(`${key}AuthBanner`),
          checkinBtn,
          checkinBtnText: checkinBtn.querySelector('.btn-text'),
          spinner: document.getElementById(`${key}Spinner`),
          openBtn: document.getElementById(`${key}OpenBtn`)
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

  const siteStates = {};
  const siteRequestTokens = Object.fromEntries(SITE_KEYS.map((key) => [key, 0]));
  const pendingCheckins = new Set();
  let isCheckingAll = false;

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

  function renderSiteCard(siteKey) {
    const site = SITES[siteKey];
    const els = siteElements[siteKey];
    const state = siteStates[siteKey];
    const checkingIn = pendingCheckins.has(siteKey);

    if (!state) {
      els.pill.className = 'status-pill status-loading';
      els.pill.textContent = '检测中';
      els.desc.textContent = '正在获取签到信息...';
      els.checkinBtn.disabled = true;
      return;
    }

    if (state.failed) {
      els.avatar.textContent = site.defaultAvatar;
      els.account.textContent = '后台服务未响应';
      els.pill.className = 'status-pill status-danger';
      els.pill.textContent = '状态不可用';
      els.desc.textContent = '后台服务尚未就绪，请点击右上角刷新重试';
      els.authBanner.classList.add('hidden');
      els.checkinBtn.disabled = true;
      els.checkinBtn.className = 'btn btn-primary btn-sm';
      els.checkinBtnText.textContent = siteKey === 'openminds' ? '立即领取' : '立即签到';
      els.spinner.classList.add('hidden');
      els.openBtn.textContent = site.openLabel;
      return;
    }

    const { config, hasAuth, user, checkinDetail, isRecorded, checked, disabled, unavailable, balanceFull, hasError } = state;

    if (hasAuth) {
      const name = user.display_name || user.username || user.email || `${site.name} 用户`;
      const extra = user.email && user.email !== name
        ? ` · ${user.email}`
        : user.role
          ? ` · 角色 ${user.role}`
          : '';
      els.avatar.textContent = (name[0] || site.defaultAvatar).toUpperCase();
      els.account.textContent = `${name}${extra}`;
      els.authBanner.classList.add('hidden');
      els.openBtn.textContent = site.openLabel;
    } else {
      els.avatar.textContent = '?';
      els.account.textContent = '未登录 · 请同步站点凭据';
      els.authBanner.classList.remove('hidden');
      els.openBtn.textContent = '前往登录';
    }

    els.pill.className = 'status-pill';
    let btnClass = 'btn btn-sm btn-primary';
    let btnLabel = '立即签到';

    if (siteKey === 'openminds') {
      btnLabel = '立即领取';
      if (!hasAuth) {
        els.pill.classList.add('status-warning');
        els.pill.textContent = '凭据未就绪';
        els.desc.textContent = '登录该站点后将自动同步并执行额度领取';
      } else if (disabled) {
        els.pill.classList.add('status-warning');
        els.pill.textContent = '暂不可领取';
        els.desc.textContent = `${site.name} 每日额度领取已暂停`;
      } else if (checked) {
        els.pill.classList.add('status-success');
        els.pill.textContent = `${site.period}已领取`;
        els.desc.textContent = isRecorded ? config.lastCheckinMsg : `${site.period}额度已领取`;
        btnClass = 'btn btn-sm btn-done';
        btnLabel = `${site.period}已领取`;
      } else if (balanceFull) {
        els.pill.classList.add('status-warning');
        els.pill.textContent = '余额已满';
        els.desc.textContent = '当前额度已满，稍后自动检查领取';
        btnLabel = '暂不可领取';
      } else if (!checkinDetail && config.lastCheckinStatus === 'no_token') {
        els.pill.classList.add('status-warning');
        els.pill.textContent = '凭据未就绪';
        els.desc.textContent = config.lastCheckinMsg || '请重新登录以刷新凭据';
      } else if (hasError) {
        els.pill.classList.add('status-danger');
        els.pill.textContent = '领取失败';
        els.desc.textContent = config.lastCheckinMsg || '领取请求遇到错误，请点击重试';
        btnLabel = '重试领取';
      } else {
        els.pill.classList.add('status-warning');
        els.pill.textContent = `${site.period}待领取`;
        els.desc.textContent = '点击立即领取每日额度';
      }
    } else if (!hasAuth) {
      els.pill.classList.add('status-warning');
      els.pill.textContent = '凭据未就绪';
      els.desc.textContent = '登录该站点后将自动同步并执行签到';
    } else if (disabled) {
      els.pill.classList.add('status-warning');
      els.pill.textContent = '签到未开启';
      els.desc.textContent = `${site.name} 当前未开启每日签到功能`;
    } else if (checked) {
      els.pill.classList.add('status-success');
      els.pill.textContent = `${site.period}已签到`;
      els.desc.textContent = isRecorded ? config.lastCheckinMsg : `${site.period}签到已完成`;
      btnClass = 'btn btn-sm btn-done';
      btnLabel = `${site.period}已签到`;
    } else if (unavailable) {
      els.pill.classList.add('status-warning');
      els.pill.textContent = '暂不可签到';
      els.desc.textContent = '请打开签到页查看详情';
    } else if (!checkinDetail && config.lastCheckinStatus === 'no_token') {
      els.pill.classList.add('status-warning');
      els.pill.textContent = '凭据未就绪';
      els.desc.textContent = config.lastCheckinMsg || '请重新登录以刷新凭据';
    } else if (hasError) {
      els.pill.classList.add('status-danger');
      els.pill.textContent = '签到失败';
      els.desc.textContent = config.lastCheckinMsg || '签到请求遇到错误，请点击重试';
      btnLabel = '重试签到';
    } else {
      els.pill.classList.add('status-warning');
      els.pill.textContent = `${site.period}待签到`;
      els.desc.textContent = '点击立即签到领取当前周期奖励';
    }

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
    }

    els.checkinBtn.className = btnClass;
    els.checkinBtn.disabled = checkingIn || !hasAuth || disabled || unavailable || balanceFull;
    els.spinner.classList.toggle('hidden', !checkingIn);
    els.checkinBtnText.textContent = checkingIn ? (siteKey === 'openminds' ? '正在领取...' : '正在签到...') : btnLabel;
  }

  function renderSummaryAndFooter() {
    const loadedStates = SITE_KEYS.map((key) => siteStates[key]).filter(Boolean);
    if (loadedStates.length < SITE_KEYS.length) {
      summaryDot.className = 'summary-dot';
      summaryTitle.textContent = '正在检测站点状态...';
      summarySub.textContent = '同步各站点凭据与当前周期进度';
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

    summaryDot.className = 'summary-dot';
    checkinAllSpinner.classList.toggle('hidden', !isCheckingAll);

    if (isCheckingAll) {
      summaryDot.classList.add('is-pending');
      summaryTitle.textContent = '正在执行批量签到...';
      summarySub.textContent = `正在处理 ${pendingCheckins.size} 个待签站点`;
      checkinAllBtn.className = 'btn btn-primary btn-compact';
      checkinAllBtn.disabled = true;
      checkinAllBtnText.textContent = '签到中...';
    } else if (failedCount === total) {
      summaryDot.classList.add('is-error');
      summaryTitle.textContent = '后台服务暂不可用';
      summarySub.textContent = '请点击右上角刷新重试';
      checkinAllBtn.className = 'btn btn-done btn-compact';
      checkinAllBtn.disabled = true;
      checkinAllBtnText.textContent = '无法签到';
    } else if (checkedCount === total) {
      summaryDot.classList.add('is-done');
      summaryTitle.textContent = `今日已完成 ${checkedCount}/${total}`;
      summarySub.textContent = '所有站点均已完成签到';
      checkinAllBtn.className = 'btn btn-done btn-compact';
      checkinAllBtn.disabled = true;
      checkinAllBtnText.textContent = '已全部完成';
    } else if (checkableKeys.length > 0) {
      summaryDot.classList.add(errorCount > 0 ? 'is-error' : 'is-pending');
      summaryTitle.textContent = `今日已完成 ${checkedCount}/${total}`;
      const hints = [`${checkableKeys.length} 个站点可签到`];
      if (unauthCount > 0) hints.push(`${unauthCount} 个未登录`);
      summarySub.textContent = hints.join(' · ');
      checkinAllBtn.className = 'btn btn-primary btn-compact';
      checkinAllBtn.disabled = false;
      checkinAllBtnText.textContent = '一键全部签到';
    } else {
      summaryDot.classList.add('is-pending');
      summaryTitle.textContent = `今日已完成 ${checkedCount}/${total}`;
      summarySub.textContent = unauthCount > 0
        ? `${unauthCount} 个站点需登录后同步凭据`
        : '当前无可执行的签到任务';
      checkinAllBtn.className = 'btn btn-done btn-compact';
      checkinAllBtn.disabled = true;
      checkinAllBtnText.textContent = '暂无可签';
    }

    // 同步全局配置开关与最近一次检查时间
    const firstValid = validStates[0];
    if (firstValid) {
      autoStartupToggle.checked = !!firstValid.config.autoCheckinOnStartup;
      notificationToggle.checked = !!firstValid.config.enableNotification;
      dailyAlarmToggle.checked = !!firstValid.config.dailyAlarmEnabled;
    }

    const latestTime = validStates.reduce((max, s) => {
      const t = s.config.lastCheckinTime || 0;
      return t > max ? t : max;
    }, 0);
    const formatted = formatTime(latestTime);
    lastCheckText.textContent = formatted ? `最近检查 ${formatted}` : '尚未执行检查';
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

  function switchView(showSettings) {
    mainView.classList.toggle('hidden', showSettings);
    settingsView.classList.toggle('hidden', !showSettings);
    settingsView.setAttribute('aria-hidden', String(!showSettings));
  }

  // 事件绑定
  SITE_KEYS.forEach((key) => {
    const els = siteElements[key];
    els.checkinBtn.addEventListener('click', () => triggerSingleCheckin(key));
    els.openBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: SITES[key].url });
    });
  });

  checkinAllBtn.addEventListener('click', triggerAllCheckins);
  refreshAllBtn.addEventListener('click', loadAllSites);
  openSettingsBtn.addEventListener('click', () => switchView(true));
  closeSettingsBtn.addEventListener('click', () => switchView(false));

  autoStartupToggle.addEventListener('change', () => {
    sendMessage({
      type: 'UPDATE_CONFIG',
      payload: { autoCheckinOnStartup: autoStartupToggle.checked }
    });
  });

  notificationToggle.addEventListener('change', () => {
    sendMessage({
      type: 'UPDATE_CONFIG',
      payload: { enableNotification: notificationToggle.checked }
    });
  });

  dailyAlarmToggle.addEventListener('change', () => {
    sendMessage({
      type: 'UPDATE_CONFIG',
      payload: { dailyAlarmEnabled: dailyAlarmToggle.checked }
    });
  });

  loadAllSites();
});
