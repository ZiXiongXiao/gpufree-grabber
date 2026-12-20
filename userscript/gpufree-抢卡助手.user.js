// ==UserScript==
// @name         算力自由(GPUFree)抢卡助手
// @namespace    https://www.gpufree.cn/grabber
// @version      1.0.0
// @description  算力自由平台 GPU 资源不足时自动轮询开机抢卡，成功后声音/弹窗/通知提醒，支持多实例、可配间隔、断线自动续跑
// @author       Doubao
// @match        https://www.gpufree.cn/console/*
// @match        https://www.gpufree.cn/console/instances*
// @run-at       document-idle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_notification
// @grant        GM_registerMenuCommand
// @connect      www.gpufree.cn
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  /* ============================ 基础常量 ============================ */
  const API_BASE = 'https://www.gpufree.cn';
  // 新数据中心集合（与前端 isNewApiDataCenter 保持一致）
  const NEW_DC_SET = new Set(['8', 'mthreads-sjq', '9', 'ah02', '11', 'mthreads-bf']);
  const MIN_INTERVAL = 2;          // 最小轮询间隔（秒），避免请求过快
  const DEFAULT_INTERVAL = 5;      // 默认间隔（秒）
  const MAX_LOG = 200;             // 日志最多保留条数
  const STORE_KEY = 'gpufree_grabber_cfg_v1';
  const RUN_KEY = 'gpufree_grabber_running_v1';

  /* ============================ 工具函数 ============================ */
  function getCookie(name) {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function nowStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
  function fmtDuration(ms) {
    const s = Math.floor(ms / 1000);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
  }
  function isNewDC(id) {
    return id != null && NEW_DC_SET.has(String(id));
  }
  function isStopped(inst) {
    return inst && (inst.sub_status === 'STOPPED' || inst.status === 5);
  }

  // GM 存储兜底
  function gmGet(k, def) {
    try {
      if (typeof GM_getValue === 'function') {
        const v = GM_getValue(k, undefined);
        return v === undefined ? def : v;
      }
    } catch (e) { /* ignore */ }
    try {
      const raw = localStorage.getItem(k);
      return raw ? JSON.parse(raw) : def;
    } catch (e) { return def; }
  }
  function gmSet(k, v) {
    try { if (typeof GM_setValue === 'function') { GM_setValue(k, v); return; } } catch (e) { /* ignore */ }
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ }
  }

  /* ============================ 网络封装 ============================ */
  // 统一请求：自动带 Authorization，返回解析后的 JSON
  async function request(path, options = {}) {
    const token = getCookie('access_token');
    const headers = Object.assign(
      { 'Accept': 'application/json' },
      options.body ? { 'Content-Type': 'application/json' } : {},
      options.headers || {}
    );
    if (token) headers['Authorization'] = 'Bearer ' + token;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    let resp;
    try {
      resp = await fetch(API_BASE + path, {
        method: options.method || 'GET',
        headers,
        body: options.body || undefined,
        signal: ctrl.signal,
        credentials: 'include',
      });
    } finally {
      clearTimeout(timer);
    }

    // 401：登录态失效
    if (resp.status === 401) {
      const err = new Error('登录态已失效（401）');
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    let json = null;
    const text = await resp.text();
    try { json = text ? JSON.parse(text) : null; } catch (e) {
      const err = new Error('响应解析失败: ' + text.slice(0, 80));
      err.httpStatus = resp.status;
      throw err;
    }
    if (!resp.ok) {
      const err = new Error((json && (json.msg || json.message)) || ('HTTP ' + resp.status));
      err.httpStatus = resp.status;
      err.payload = json;
      throw err;
    }
    return json;
  }

  // 拉取实例列表
  async function listInstances() {
    const q = '/api/v1/jupyter/list_instance_pages?page_no=1&page_size=100&stop_time_order=&status=&nick_name=';
    const j = await request(q);
    return (j && j.data && Array.isArray(j.data.dataList)) ? j.data.dataList : [];
  }

  // 资源检查（老数据中心）。code===200 表示有资源
  async function checkResource(inst) {
    const q = `/api/v1/jupyter/ide_res?start_mode=gpu&web_ide_instance_id=${inst.webide_instance_id}`;
    return request(q);
  }

  // 真正启动实例
  async function startInstance(inst) {
    if (isNewDC(inst.data_center_id)) {
      // 新数据中心：PATCH /instances/{uuid}/status
      return request(`/api/v1/instances/${inst.webide_instance_uuid}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'POWER-ON', mode: 'GPU' }),
      });
    }
    // 老数据中心：PUT /inferring-api/webide/
    return request('/api/v1/inferring-api/webide/', {
      method: 'PUT',
      body: JSON.stringify({
        instance_id: inst.webide_instance_id,
        instance_uuid: inst.webide_instance_uuid,
        start_mode: 'gpu',
        action: 'start',
      }),
    });
  }

  /* ============================ 全局状态 ============================ */
  const savedCfg = gmGet(STORE_KEY, {}) || {};
  const state = {
    running: false,
    instances: [],
    selected: new Set(savedCfg.selected || []),   // 选中的实例 uuid
    interval: savedCfg.interval || DEFAULT_INTERVAL,
    attempts: 0,
    startedAt: 0,
    stopFlag: false,
    loopTimer: null,
    successUuid: null,
  };

  /* ============================ 样式注入 ============================ */
  const css = `
  #gf-wrap{position:fixed;top:80px;right:20px;z-index:2147483647;width:320px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:13px;color:#e6e8ec;box-shadow:0 10px 40px rgba(0,0,0,.45);border-radius:12px;overflow:hidden;background:#1f2430;border:1px solid #333b4d;user-select:none}
  #gf-wrap.gf-min .gf-body{display:none}
  #gf-wrap.gf-success{border-color:#36d399;box-shadow:0 0 0 2px rgba(54,211,153,.35),0 10px 40px rgba(0,0,0,.5)}
  .gf-head{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#262d3d;cursor:move}
  .gf-dot{width:9px;height:9px;border-radius:50%;background:#8a93a6;flex:0 0 auto}
  .gf-dot.on{background:#36d399;box-shadow:0 0 8px #36d399}
  .gf-dot.busy{background:#fbbd23;box-shadow:0 0 8px #fbbd23}
  .gf-title{font-weight:600;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .gf-headbtn{cursor:pointer;color:#aeb6c6;background:none;border:none;font-size:14px;line-height:1;padding:2px 4px}
  .gf-headbtn:hover{color:#fff}
  .gf-body{padding:12px;max-height:70vh;overflow-y:auto}
  .gf-row{display:flex;align-items:center;gap:8px;margin-bottom:8px}
  .gf-label{color:#9aa3b5;flex:0 0 auto}
  .gf-inst{display:flex;align-items:flex-start;gap:8px;padding:8px;border:1px solid #333b4d;border-radius:8px;margin-bottom:6px;cursor:pointer;background:#252c3c}
  .gf-inst:hover{border-color:#4a5570}
  .gf-inst input{margin-top:2px}
  .gf-inst-name{font-weight:600;word-break:break-all}
  .gf-inst-meta{color:#9aa3b5;font-size:11px;margin-top:2px;line-height:1.5}
  .gf-badge{display:inline-block;padding:1px 6px;border-radius:6px;font-size:10px;margin-left:4px}
  .gf-badge.run{background:rgba(54,211,153,.18);color:#36d399}
  .gf-badge.stop{background:rgba(251,189,35,.18);color:#fbbd23}
  .gf-badge.other{background:rgba(138,147,166,.2);color:#aeb6c6}
  .gf-input{width:64px;background:#1a1f2b;border:1px solid #3a4358;border-radius:6px;color:#e6e8ec;padding:5px 8px;outline:none}
  .gf-input:focus{border-color:#5b8cff}
  .gf-btn{flex:1;border:none;border-radius:8px;padding:8px 10px;font-weight:600;cursor:pointer;color:#fff}
  .gf-btn-start{background:linear-gradient(135deg,#3b82f6,#2563eb)}
  .gf-btn-stop{background:linear-gradient(135deg,#f43f5e,#e11d48)}
  .gf-btn-ghost{background:#333b4d;color:#cfd6e4;font-weight:500}
  .gf-btn:hover{filter:brightness(1.08)}
  .gf-btn:disabled{opacity:.5;cursor:not-allowed;filter:none}
  .gf-stats{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0}
  .gf-stat{background:#252c3c;border:1px solid #333b4d;border-radius:8px;padding:7px 9px}
  .gf-stat .k{color:#9aa3b5;font-size:10px}
  .gf-stat .v{font-weight:600;margin-top:2px;font-size:13px;word-break:break-all}
  .gf-log{background:#161a24;border:1px solid #2c3344;border-radius:8px;height:120px;overflow-y:auto;padding:7px 9px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;line-height:1.6;white-space:pre-wrap;word-break:break-all}
  .gf-log .l-info{color:#aeb6c6}
  .gf-log .l-ok{color:#36d399}
  .gf-log .l-warn{color:#fbbd23}
  .gf-log .l-err{color:#f87272}
  .gf-hint{color:#7e879a;font-size:11px;line-height:1.5;margin-top:8px}
  .gf-checkline{display:flex;align-items:center;gap:6px;margin:6px 0;color:#cfd6e4;cursor:pointer}
  .gf-empty{color:#9aa3b5;text-align:center;padding:14px 0}
  `;
  const styleEl = document.createElement('style');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  /* ============================ 构建 UI ============================ */
  const wrap = document.createElement('div');
  wrap.id = 'gf-wrap';
  wrap.innerHTML = `
    <div class="gf-head" id="gf-head">
      <span class="gf-dot" id="gf-dot"></span>
      <span class="gf-title">算力自由 · 抢卡助手</span>
      <button class="gf-headbtn" id="gf-min" title="折叠">—</button>
      <button class="gf-headbtn" id="gf-close" title="隐藏（刷新页面恢复）">×</button>
    </div>
    <div class="gf-body">
      <div class="gf-row" style="justify-content:space-between">
        <span class="gf-label">选择实例（可多选）</span>
        <button class="gf-btn gf-btn-ghost" style="flex:0 0 auto;padding:4px 10px" id="gf-refresh">刷新列表</button>
      </div>
      <div id="gf-inst-list"><div class="gf-empty">加载中…</div></div>

      <div class="gf-row">
        <span class="gf-label">轮询间隔</span>
        <input type="number" class="gf-input" id="gf-interval" min="${MIN_INTERVAL}" value="${state.interval}">
        <span class="gf-label">秒</span>
        <label class="gf-checkline" style="margin-left:auto" title="页面意外刷新后自动继续抢卡">
          <input type="checkbox" id="gf-autoresume" ${gmGet(RUN_KEY, false) ? 'checked' : ''}> 自动续跑
        </label>
      </div>

      <div class="gf-row">
        <button class="gf-btn gf-btn-start" id="gf-toggle">开始抢卡</button>
      </div>

      <div class="gf-stats">
        <div class="gf-stat"><div class="k">尝试次数</div><div class="v" id="gf-st-attempt">0</div></div>
        <div class="gf-stat"><div class="k">已运行</div><div class="v" id="gf-st-elapsed">00:00:00</div></div>
        <div class="gf-stat" style="grid-column:1/3"><div class="k">最后结果</div><div class="v" id="gf-st-last">—</div></div>
      </div>

      <div class="gf-log" id="gf-log"></div>
      <div class="gf-hint">提示：间隔不低于 ${MIN_INTERVAL} 秒更稳妥；抢卡成功后会响铃并弹窗。请保持本页面处于登录状态，电脑不要休眠。</div>
    </div>`;
  document.body.appendChild(wrap);

  // DOM 引用
  const el = {
    dot: document.getElementById('gf-dot'),
    instList: document.getElementById('gf-inst-list'),
    interval: document.getElementById('gf-interval'),
    toggle: document.getElementById('gf-toggle'),
    refresh: document.getElementById('gf-refresh'),
    log: document.getElementById('gf-log'),
    attempt: document.getElementById('gf-st-attempt'),
    elapsed: document.getElementById('gf-st-elapsed'),
    last: document.getElementById('gf-st-last'),
    autoresume: document.getElementById('gf-autoresume'),
    head: document.getElementById('gf-head'),
    min: document.getElementById('gf-min'),
    close: document.getElementById('gf-close'),
  };

  /* ============================ 日志 ============================ */
  function log(msg, level = 'info') {
    const line = document.createElement('div');
    line.className = 'l-' + level;
    line.textContent = `[${nowStr()}] ${msg}`;
    el.log.appendChild(line);
    while (el.log.childNodes.length > MAX_LOG) el.log.removeChild(el.log.firstChild);
    el.log.scrollTop = el.log.scrollHeight;
  }

  /* ============================ 提示音（Web Audio） ============================ */
  let audioCtx = null, beepTimer = null;
  function startBeep() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const beepOnce = () => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'sine';
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.001, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(); o.stop(audioCtx.currentTime + 0.4);
      };
      beepOnce();
      beepTimer = setInterval(beepOnce, 600);
    } catch (e) { /* ignore */ }
  }
  function stopBeep() {
    if (beepTimer) { clearInterval(beepTimer); beepTimer = null; }
  }

  /* ============================ 浏览器通知 ============================ */
  function notify(title, text) {
    try {
      if (typeof GM_notification === 'function') {
        GM_notification({ title, text, timeout: 0 });
        return;
      }
    } catch (e) { /* ignore */ }
    try {
      if ('Notification' in window) {
        if (Notification.permission === 'granted') {
          new Notification(title, { body: text });
        } else if (Notification.permission !== 'denied') {
          Notification.requestPermission().then((p) => {
            if (p === 'granted') new Notification(title, { body: text });
          });
        }
      }
    } catch (e) { /* ignore */ }
  }

  /* ============================ 标题闪烁 ============================ */
  const origTitle = document.title;
  let titleTimer = null;
  function startTitleBlink() {
    let flag = false;
    titleTimer = setInterval(() => {
      document.title = (flag ? '🎉 抢卡成功！' : '★ 请查看 ★');
      flag = !flag;
    }, 700);
  }
  function stopTitleBlink() {
    if (titleTimer) { clearInterval(titleTimer); titleTimer = null; }
    document.title = origTitle;
  }

  /* ============================ 渲染实例列表 ============================ */
  function statusBadge(inst) {
    if (isStopped(inst)) return '<span class="gf-badge stop">已关机</span>';
    if (String(inst.sub_status).indexOf('RUN') >= 0 || inst.status === 1)
      return '<span class="gf-badge run">运行中</span>';
    return '<span class="gf-badge other">' + (inst.sub_status || '状态' + inst.status) + '</span>';
  }
  function renderInstances() {
    if (!state.instances.length) {
      el.instList.innerHTML = '<div class="gf-empty">暂无实例，可点「刷新列表」</div>';
      return;
    }
    el.instList.innerHTML = '';
    state.instances.forEach((inst) => {
      const item = document.createElement('div');
      item.className = 'gf-inst';
      const checked = state.selected.has(inst.webide_instance_uuid) ? 'checked' : '';
      item.innerHTML = `
        <input type="checkbox" ${checked}>
        <div style="flex:1;min-width:0">
          <div class="gf-inst-name">${inst.nick_name || inst.webide_instance_uuid}${statusBadge(inst)}</div>
          <div class="gf-inst-meta">
            ${inst.product_name || ''} · ${inst.data_center_name || ''}<br>
            ID：${inst.webide_instance_uuid}
          </div>
        </div>`;
      item.addEventListener('click', (e) => {
        if (e.target.tagName !== 'INPUT') {
          const cb = item.querySelector('input');
          cb.checked = !cb.checked;
        }
        const cb = item.querySelector('input');
        if (cb.checked) state.selected.add(inst.webide_instance_uuid);
        else state.selected.delete(inst.webide_instance_uuid);
        saveCfg();
      });
      el.instList.appendChild(item);
    });
  }

  async function refreshInstances() {
    try {
      state.instances = await listInstances();
      // 自动选中新出现的关机实例（仅当用户尚未做过选择时）
      renderInstances();
      const stopped = state.instances.filter(isStopped).map((i) => i.webide_instance_uuid);
      el.last.textContent = `已加载 ${state.instances.length} 个实例，${stopped.length} 个关机`;
      log(`实例列表已刷新：共 ${state.instances.length} 个，关机 ${stopped.length} 个`, 'info');
    } catch (e) {
      log('刷新实例失败：' + e.message, 'err');
      if (e.code === 'UNAUTHORIZED') handleUnauthorized();
    }
  }

  /* ============================ 配置保存 ============================ */
  function saveCfg() {
    gmSet(STORE_KEY, {
      selected: Array.from(state.selected),
      interval: state.interval,
    });
  }

  /* ============================ 401 处理 ============================ */
  function handleUnauthorized() {
    state.stopFlag = true;
    state.running = false;
    gmSet(RUN_KEY, false);
    log('登录态已失效，3 秒后尝试自动刷新页面恢复…', 'err');
    el.last.textContent = '登录失效，即将自动刷新';
    setTimeout(() => {
      // 若刷新后仍需登录，浏览器会停在登录页，用户重新登录即可
      if (el.autoresume.checked) gmSet(RUN_KEY, true);
      location.reload();
    }, 3000);
    updateUI();
  }

  /* ============================ 单个实例抢卡流程 ============================ */
  // 返回 'success' | 'no-resource' | 'skip' | 'error'
  async function grabOne(inst) {
    try {
      // 老数据中心：先检查资源
      if (!isNewDC(inst.data_center_id)) {
        const check = await checkResource(inst);
        if (check.code !== 200) {
          return { result: 'no-resource', msg: check.msg || check.data || '资源不足' };
        }
        if (inst.additional_info && inst.additional_info.is_plan_expired == 1) {
          return { result: 'error', msg: '实例已到期，需先续费，跳过' };
        }
      }
      // 真正启动
      const start = await startInstance(inst);
      if (start.code === 200) {
        return { result: 'success', msg: '开机指令已下发' };
      }
      return { result: 'error', msg: start.msg || ('启动返回 code ' + start.code) };
    } catch (e) {
      if (e.code === 'UNAUTHORIZED') throw e;
      return { result: 'error', msg: e.message };
    }
  }

  /* ============================ 主循环 ============================ */
  async function loop() {
    if (state.stopFlag) return;
    el.dot.className = 'gf-dot busy';

    // 每轮先刷新实例状态，确保只对仍关机的目标操作
    try {
      state.instances = await listInstances();
      renderInstances();
    } catch (e) {
      if (e.code === 'UNAUTHORIZED') { handleUnauthorized(); return; }
      log('获取实例状态失败，本轮沿用旧数据：' + e.message, 'warn');
    }

    const targets = state.instances.filter(
      (i) => state.selected.has(i.webide_instance_uuid) && isStopped(i)
    );

    if (!targets.length) {
      log('当前没有选中的关机实例，等待下一轮…', 'warn');
      el.last.textContent = '无选中的关机实例';
    }

    for (const inst of targets) {
      if (state.stopFlag) break;
      state.attempts += 1;
      el.attempt.textContent = state.attempts;
      const r = await grabOne(inst);
      const name = inst.nick_name || inst.webide_instance_uuid;

      if (r.result === 'success') {
        el.last.textContent = `🎉 ${name} 抢卡成功`;
        log(`🎉 ${name} 抢卡成功！${r.msg}`, 'ok');
        onSuccess(inst);
        return;
      } else if (r.result === 'no-resource') {
        el.last.textContent = `${name} 资源不足，继续等待`;
        log(`${name} 资源不足（第 ${state.attempts} 次尝试）`, 'warn');
      } else {
        el.last.textContent = `${name}：${r.msg}`;
        log(`${name}：${r.msg}`, 'err');
      }
    }

    // 计算下一轮等待（带 ±25% 随机抖动，降低请求特征）
    const base = Math.max(MIN_INTERVAL, state.interval) * 1000;
    const wait = Math.round(base * (0.75 + Math.random() * 0.5));
    el.dot.className = 'gf-dot on';
    if (!state.stopFlag) {
      state.loopTimer = setTimeout(loop, wait);
    }
  }

  /* ============================ 成功处理 ============================ */
  function onSuccess(inst) {
    state.running = false;
    state.stopFlag = true;
    state.successUuid = inst.webide_instance_uuid;
    gmSet(RUN_KEY, false);
    wrap.classList.add('gf-success');
    el.dot.className = 'gf-dot on';
    el.toggle.textContent = '开始抢卡';
    el.toggle.className = 'gf-btn gf-btn-start';
    startBeep();
    startTitleBlink();
    notify('算力自由抢卡成功', (inst.nick_name || '') + ' 已成功开机，请回到控制台查看');

    // 弹窗确认（关闭响铃）
    setTimeout(() => {
      if (confirm('抢卡成功！实例已开始开机。\n点击「确定」停止提示音并刷新控制台页面。')) {
        stopBeep(); stopTitleBlink();
        location.reload();
      } else {
        stopBeep(); stopTitleBlink();
      }
    }, 500);
  }

  /* ============================ UI 状态更新 ============================ */
  function updateUI() {
    if (state.running) {
      el.dot.className = 'gf-dot on';
      el.toggle.textContent = '停止抢卡';
      el.toggle.className = 'gf-btn gf-btn-stop';
      el.interval.disabled = true;
    } else {
      el.dot.className = 'gf-dot';
      el.toggle.textContent = '开始抢卡';
      el.toggle.className = 'gf-btn gf-btn-start';
      el.interval.disabled = false;
    }
  }

  function start() {
    if (!state.selected.size) {
      alert('请先勾选要抢的实例');
      return;
    }
    if (!getCookie('access_token')) {
      alert('未检测到登录信息，请先登录');
      return;
    }
    state.running = true;
    state.stopFlag = false;
    state.attempts = 0;
    state.startedAt = Date.now();
    el.attempt.textContent = '0';
    gmSet(RUN_KEY, el.autoresume.checked);
    updateUI();
    log('开始自动抢卡，间隔 ' + Math.max(MIN_INTERVAL, state.interval) + ' 秒', 'ok');
    // 请求通知权限
    try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (e) { /* ignore */ }
    loop();
  }

  function stop() {
    state.running = false;
    state.stopFlag = true;
    if (state.loopTimer) { clearTimeout(state.loopTimer); state.loopTimer = null; }
    gmSet(RUN_KEY, false);
    el.dot.className = 'gf-dot';
    updateUI();
    log('已手动停止', 'info');
    el.last.textContent = '已停止';
  }

  /* ============================ 事件绑定 ============================ */
  el.toggle.addEventListener('click', () => (state.running ? stop() : start()));
  el.refresh.addEventListener('click', refreshInstances);
  el.interval.addEventListener('change', () => {
    let v = parseFloat(el.interval.value);
    if (isNaN(v) || v < MIN_INTERVAL) v = MIN_INTERVAL;
    el.interval.value = v;
    state.interval = v;
    saveCfg();
  });
  el.autoresume.addEventListener('change', () => {
    if (state.running) gmSet(RUN_KEY, el.autoresume.checked);
  });
  el.min.addEventListener('click', () => wrap.classList.toggle('gf-min'));
  el.close.addEventListener('click', () => wrap.remove());

  // 拖动
  (function makeDraggable() {
    let dragging = false, dx = 0, dy = 0;
    el.head.addEventListener('mousedown', (e) => {
      dragging = true;
      const rect = wrap.getBoundingClientRect();
      dx = e.clientX - rect.left; dy = e.clientY - rect.top;
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      let x = e.clientX - dx, y = e.clientY - dy;
      x = Math.max(0, Math.min(window.innerWidth - 60, x));
      y = Math.max(0, Math.min(window.innerHeight - 40, y));
      wrap.style.left = x + 'px';
      wrap.style.top = y + 'px';
      wrap.style.right = 'auto';
    });
    document.addEventListener('mouseup', () => { dragging = false; });
  })();

  // 运行时长计时
  setInterval(() => {
    if (state.running && state.startedAt) {
      el.elapsed.textContent = fmtDuration(Date.now() - state.startedAt);
    }
  }, 1000);

  // 菜单命令
  try {
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('显示/隐藏 抢卡助手面板', () => {
        if (document.getElementById('gf-wrap')) wrap.remove();
        else document.body.appendChild(wrap);
      });
    }
  } catch (e) { /* ignore */ }

  /* ============================ 初始化 & 自动续跑 ============================ */
  (async function init() {
    await refreshInstances();
    // 若没有任何已选实例，默认勾选所有关机实例
    if (!state.selected.size) {
      state.instances.filter(isStopped).forEach((i) => state.selected.add(i.webide_instance_uuid));
      renderInstances();
      saveCfg();
    }
    updateUI();
    // 自动续跑
    if (gmGet(RUN_KEY, false) && el.autoresume.checked) {
      log('检测到自动续跑标记，恢复抢卡任务', 'ok');
      start();
    }
  })();
})();
