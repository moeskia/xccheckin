// popup.js - 弹出面板逻辑控制

document.addEventListener('DOMContentLoaded', () => {
  const userAvatar = document.getElementById('userAvatar');
  const userName = document.getElementById('userName');
  const userSub = document.getElementById('userSub');
  const refreshBtn = document.getElementById('refreshBtn');
  const noAuthAlert = document.getElementById('noAuthAlert');
  const goToLoginBtn = document.getElementById('goToLoginBtn');

  const checkinPill = document.getElementById('checkinPill');
  const checkinDesc = document.getElementById('checkinDesc');
  const statTotalCount = document.getElementById('statTotalCount');
  const statDailyAmount = document.getElementById('statDailyAmount');
  const statTotalAmount = document.getElementById('statTotalAmount');

  const manualCheckinBtn = document.getElementById('manualCheckinBtn');
  const btnSpinner = document.getElementById('btnSpinner');
  const openDashboardBtn = document.getElementById('openDashboardBtn');

  const autoStartupToggle = document.getElementById('autoStartupToggle');
  const notificationToggle = document.getElementById('notificationToggle');
  const dailyAlarmToggle = document.getElementById('dailyAlarmToggle');
  const lastTimeText = document.getElementById('lastTimeText');

  function formatTime(timestamp) {
    if (!timestamp) return '-';
    const date = new Date(timestamp);
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${m}-${d} ${hh}:${mm}`;
  }

  function formatAmount(num) {
    if (num === null || num === undefined) return '-';
    return Number(num).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function renderUI(data) {
    const { config, authData, checkinDetail, todayDate } = data;

    if (authData && authData.authToken) {
      noAuthAlert.classList.add('hidden');
      const user = authData.user || {};
      const name = user.display_name || user.username || user.email || '星驰API 用户';
      userName.textContent = name;
      userAvatar.textContent = (name[0] || 'U').toUpperCase();

      if (user.email && user.email !== name) {
        userSub.textContent = user.email;
      } else if (user.role) {
        userSub.textContent = `角色: ${user.role}`;
      } else {
        userSub.textContent = '已绑定登录凭据';
      }
    } else {
      userName.textContent = '未登录';
      userSub.textContent = '请登录以开启自动签到';
      userAvatar.textContent = '?';
      noAuthAlert.classList.remove('hidden');
    }

    checkinPill.className = 'status-pill';
    const isToday = config.lastCheckinDate === todayDate;
    const isTodayChecked = isToday && (config.lastCheckinStatus === 'success' || config.lastCheckinStatus === 'already');
    const serverClaimedToday = checkinDetail && checkinDetail.claimed_today === true;
    const disabled = checkinDetail ? checkinDetail.enabled === false : (isToday && config.lastCheckinStatus === 'disabled');

    if (disabled) {
      checkinPill.classList.add('status-warning');
      checkinPill.textContent = '签到未开启';
      checkinDesc.textContent = '星驰API系统当前未开启每日签到功能';
      manualCheckinBtn.querySelector('.btn-text').textContent = '立即签到';
    } else if (serverClaimedToday || isTodayChecked) {
      checkinPill.classList.add('status-success');
      checkinPill.textContent = '今日已签到';
      // lastCheckinMsg 可能是旧的错误信息（如用户在网页上手动签到），只在本地也记录为今日已签时使用
      checkinDesc.textContent = isTodayChecked ? config.lastCheckinMsg : '今天已成功完成签到，明天继续来领吧！';
      manualCheckinBtn.querySelector('.btn-text').textContent = '今日已签到';
    } else if (config.lastCheckinStatus === 'no_token') {
      checkinPill.classList.add('status-warning');
      checkinPill.textContent = '凭据未就绪';
      checkinDesc.textContent = '尚未登录或登录已失效，请登录控制台后刷新';
      manualCheckinBtn.querySelector('.btn-text').textContent = '立即签到';
    } else if (config.lastCheckinStatus === 'error') {
      checkinPill.classList.add('status-danger');
      checkinPill.textContent = '签到失败';
      checkinDesc.textContent = config.lastCheckinMsg || '签到请求遇到错误，点击重试';
      manualCheckinBtn.querySelector('.btn-text').textContent = '重试签到';
    } else {
      checkinPill.classList.add('status-warning');
      checkinPill.textContent = '今日待签到';
      checkinDesc.textContent = '今天还没签到，可点击下方按钮立即领取';
      manualCheckinBtn.querySelector('.btn-text').textContent = '立即签到';
    }

    if (checkinDetail) {
      statTotalCount.textContent = `${checkinDetail.total_count ?? 0} 次`;
      statDailyAmount.textContent = formatAmount(checkinDetail.amount);
      statTotalAmount.textContent = formatAmount(checkinDetail.total_amount);
    } else {
      statTotalCount.textContent = '-';
      statDailyAmount.textContent = '-';
      statTotalAmount.textContent = '-';
    }

    autoStartupToggle.checked = !!config.autoCheckinOnStartup;
    notificationToggle.checked = !!config.enableNotification;
    dailyAlarmToggle.checked = !!config.dailyAlarmEnabled;

    if (config.lastCheckinTime) {
      lastTimeText.textContent = `上次检查: ${formatTime(config.lastCheckinTime)}`;
    } else {
      lastTimeText.textContent = '尚未执行检查';
    }
  }

  function loadData() {
    chrome.runtime.sendMessage({ type: 'GET_STATUS_INFO' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        checkinDesc.textContent = '后台服务尚未就绪，请刷新重试';
        return;
      }
      renderUI(response);
    });
  }

  manualCheckinBtn.addEventListener('click', () => {
    manualCheckinBtn.disabled = true;
    btnSpinner.classList.remove('hidden');
    manualCheckinBtn.querySelector('.btn-text').textContent = '正在签到...';

    chrome.runtime.sendMessage({ type: 'TRIGGER_CHECKIN' }, (res) => {
      manualCheckinBtn.disabled = false;
      btnSpinner.classList.add('hidden');
      loadData();
    });
  });

  refreshBtn.addEventListener('click', () => {
    refreshBtn.style.transform = 'rotate(180deg)';
    setTimeout(() => {
      refreshBtn.style.transform = 'none';
    }, 300);
    loadData();
  });

  openDashboardBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://xingchiapi.com/dashboard' });
  });

  goToLoginBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://xingchiapi.com/dashboard' });
  });

  autoStartupToggle.addEventListener('change', () => {
    chrome.runtime.sendMessage({
      type: 'UPDATE_CONFIG',
      payload: { autoCheckinOnStartup: autoStartupToggle.checked }
    });
  });

  notificationToggle.addEventListener('change', () => {
    chrome.runtime.sendMessage({
      type: 'UPDATE_CONFIG',
      payload: { enableNotification: notificationToggle.checked }
    });
  });

  dailyAlarmToggle.addEventListener('change', () => {
    chrome.runtime.sendMessage({
      type: 'UPDATE_CONFIG',
      payload: { dailyAlarmEnabled: dailyAlarmToggle.checked }
    });
  });

  loadData();
});
