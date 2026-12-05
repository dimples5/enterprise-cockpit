(() => {
  const DATA = window.COCKPIT_DATA;
  const TASK_KEY = 'cjzk-workbench-tasks-v1';
  const PIN_KEY = 'cjzk-pins-v1';
  const HANDLED_KEY = 'cjzk-handled-todos-v1';
  const FAV_ONLY_KEY = 'cjzk-fav-only-v1';

  const STATUS_MAP = {
    signed: { label: '已签订', cls: 'badge-signed', bucketHint: 'signed' },
    pending_sign: { label: '待签订', cls: 'badge-pending', bucketHint: 'boss_todo' },
    draft_needed: { label: '待拟定', cls: 'badge-draft', bucketHint: 'boss_todo' },
    sealing: { label: '待回传盖章', cls: 'badge-seal', bucketHint: 'normal' },
    negotiating: { label: '商务洽谈', cls: 'badge-nego', bucketHint: 'boss_todo' },
    deferred: { label: '暂缓', cls: 'badge-defer', bucketHint: 'deferred' },
    terminated: { label: '已终止', cls: 'badge-term', bucketHint: 'deferred' },
    no_contract: { label: '无需合同', cls: 'badge-none', bucketHint: 'deferred' },
  };

  const VIEW_META = {
    dashboard: {
      title: '经营驾驶舱',
      sub: '指标可下钻 · 漏斗可点击 · 预警可直达处理',
    },
    todos: {
      title: '章总待办清单',
      sub: '按老板行动分类，支持标记今日已处理',
    },
    ledger: {
      title: '合同签订管理台账',
      sub: '支持搜索、多维筛选、列排序、收藏置顶',
    },
    entities: {
      title: '签约主体经营统计',
      sub: '点击图表或标签查看主体明细',
    },
    workbench: {
      title: '员工工作台',
      sub: '今日任务、重点跟进与台账快捷切片',
    },
  };

  const charts = {};
  const state = {
    view: 'dashboard',
    role: 'boss',
    filter: 'all',
    status: 'all',
    query: '',
    selectedEntity: '全部',
    selectedId: null,
    sortKey: null,
    sortDir: 'asc',
    favOnly: localStorage.getItem(FAV_ONLY_KEY) === '1',
    cmdIndex: 0,
    cmdItems: [],
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  function byId(id) {
    return DATA.contracts.find((c) => c.id === id);
  }

  function loadJson(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback));
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function getPins() {
    return loadJson(PIN_KEY, {});
  }

  function togglePin(id) {
    const pins = getPins();
    pins[id] = !pins[id];
    saveJson(PIN_KEY, pins);
    toast(pins[id] ? '已加入收藏' : '已取消收藏');
    return pins[id];
  }

  function getHandled() {
    return loadJson(HANDLED_KEY, {});
  }

  function toast(msg, type = 'ok') {
    const wrap = $('#toastWrap');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity .25s';
      setTimeout(() => el.remove(), 260);
    }, 2200);
  }

  function feeText(c) {
    if (c.feeNote) return c.feeNote.replace(/，/g, ' · ');
    if (c.feeFixed != null) return `${c.feeFixed} 万`;
    return '—';
  }

  function feeShort(c) {
    if (c.feeType === 'fixed' || c.feeType === 'staged') {
      if (c.id === 'c04') return '0 / 5 / 25 万';
      return c.feeFixed != null ? `${c.feeFixed} 万` : '—';
    }
    if (c.feeType === 'ratio') return c.feeNote.split('，')[0] || '按比例';
    if (c.feeType === 'discuss') return '一事一议';
    return '—';
  }

  function statusBadge(status) {
    const meta = STATUS_MAP[status] || { label: status, cls: 'badge-none' };
    return `<span class="badge ${meta.cls}">${meta.label}</span>`;
  }

  function tagHtml(tags = []) {
    if (!tags.length) return '';
    return `<div class="tag-row">${tags.map((t) => `<span class="tag">${t}</span>`).join('')}</div>`;
  }

  function matchQuery(c, q) {
    if (!q) return true;
    const hay = [
      c.shortName,
      c.company,
      c.project,
      c.category,
      c.entity,
      c.follower,
      c.nextStep,
      ...(c.tags || []),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  }

  function filteredContracts() {
    const q = state.query.trim().toLowerCase();
    const pins = getPins();
    let rows = DATA.contracts.filter((c) => {
      const bucketOk = state.filter === 'all' ? true : c.bucket === state.filter;
      const statusOk = state.status === 'all' ? true : c.status === state.status;
      const favOk = state.favOnly ? !!pins[c.id] : true;
      return bucketOk && statusOk && favOk && matchQuery(c, q);
    });

    if (state.sortKey) {
      const key = state.sortKey;
      const dir = state.sortDir === 'asc' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        let av = a[key];
        let bv = b[key];
        if (key === 'feeFixed') {
          av = a.feeFixed == null ? -1 : a.feeFixed;
          bv = b.feeFixed == null ? -1 : b.feeFixed;
        }
        if (typeof av === 'string') av = av.toLowerCase();
        if (typeof bv === 'string') bv = bv.toLowerCase();
        if (av < bv) return -1 * dir;
        if (av > bv) return 1 * dir;
        return 0;
      });
    } else {
      rows = [...rows].sort((a, b) => Number(!!pins[b.id]) - Number(!!pins[a.id]));
    }
    return rows;
  }

  function ensureChart(id) {
    const el = document.getElementById(id);
    if (!el || typeof echarts === 'undefined') return null;
    if (charts[id]) {
      charts[id].resize();
      return charts[id];
    }
    charts[id] = echarts.init(el);
    return charts[id];
  }

  function disposeUnused() {
    Object.keys(charts).forEach((id) => {
      if (!document.getElementById(id)) {
        charts[id].dispose();
        delete charts[id];
      }
    });
  }

  function ringSvg(percent, color = '#0f766e') {
    const p = Math.max(0, Math.min(100, percent));
    const r = 20;
    const c = 2 * Math.PI * r;
    const offset = c - (p / 100) * c;
    return `<svg class="kpi-ring" viewBox="0 0 54 54" aria-hidden="true">
      <circle cx="27" cy="27" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="6"/>
      <circle cx="27" cy="27" r="${r}" fill="none" stroke="${color}" stroke-width="6"
        stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${offset}"
        transform="rotate(-90 27 27)"/>
      <text x="27" y="30" text-anchor="middle" font-size="11" font-weight="700" fill="#132033">${p}%</text>
    </svg>`;
  }

  function renderKpis() {
    const k = DATA.kpis;
    const rate = Math.round((k.signedCount / k.totalItems) * 100);
    const pendingBoss = DATA.bossTodos.priority.length + DATA.bossTodos.coordinate.length;
    $('#kpiGrid').innerHTML = `
      <div class="panel kpi" data-kpi="all">
        <div class="label">涉及项目事项</div>
        <div class="value">${k.totalItems}<span style="font-size:.95rem"> 项</span>
          <span class="delta flat">全量</span></div>
        <div class="meta">点击查看全部台账</div>
      </div>
      <div class="panel kpi signed" data-kpi="signed">
        <div class="label">已完成双方盖章</div>
        <div class="value">${k.signedCount}<span style="font-size:.95rem"> 项</span>
          <span class="delta up">+${k.signedFixedWan}万</span></div>
        <div class="meta">已签固定金额 ${k.signedFixedWan} 万</div>
      </div>
      <div class="panel kpi pending" data-kpi="advancing">
        <div class="label">待签订及推进</div>
        <div class="value">${k.advancingCount}<span style="font-size:.95rem"> 项</span>
          <span class="delta up">${k.pendingFixedWan}万</span></div>
        <div class="meta">待签固定金额（复核口径）</div>
      </div>
      <div class="panel kpi warn" data-kpi="deferred">
        <div class="label">暂缓 / 终止及其他</div>
        <div class="value">${k.deferredCount}<span style="font-size:.95rem"> 项</span>
          <span class="delta down">需关注</span></div>
        <div class="meta">含渠道自签、提篮子等</div>
      </div>
      <div class="panel kpi" data-kpi="boss">
        <div class="kpi-ring-wrap">
          ${ringSvg(rate)}
          <div>
            <div class="label">签约转化率</div>
            <div class="value" style="font-size:1.55rem;margin:6px 0">${rate}%</div>
            <div class="meta">章总待决策 ${pendingBoss} 项 · 点击进待办</div>
          </div>
        </div>
      </div>
    `;
  }

  function renderFunnel() {
    const chart = ensureChart('funnelChart');
    if (!chart) return;
    chart.setOption({
      color: ['#0f766e', '#0d9488', '#14b8a6', '#5eead4', '#99f6e4'],
      tooltip: { trigger: 'item', formatter: '{b}：{c} 项' },
      series: [
        {
          type: 'funnel',
          left: '8%',
          width: '72%',
          minSize: '20%',
          maxSize: '100%',
          sort: 'descending',
          gap: 4,
          label: { show: true, position: 'inside', formatter: '{b}\n{c}', color: '#fff', fontSize: 12 },
          itemStyle: { borderColor: '#fff', borderWidth: 1 },
          data: DATA.pipeline.map((p) => ({ name: p.label, value: p.count, key: p.key })),
        },
      ],
    });
    chart.off('click');
    chart.on('click', (params) => {
      const key = params.data.key;
      if (key === 'signed') goLedger({ filter: 'signed' });
      else if (key === 'boss') setView('todos');
      else if (key === 'sealing') goLedger({ status: 'sealing' });
      else if (key === 'drafted') goLedger({ filter: 'boss_todo' });
      else goLedger({ filter: 'all' });
      toast(`已下钻：${params.name}`);
    });
  }

  function renderDonut() {
    const chart = ensureChart('donutChart');
    if (!chart) return;
    const colors = ['#0f766e', '#1d4f91', '#b45309', '#059669', '#64748b'];
    chart.setOption({
      color: colors,
      tooltip: { trigger: 'item' },
      legend: { bottom: 0, textStyle: { fontSize: 11 } },
      series: [
        {
          type: 'pie',
          radius: ['42%', '68%'],
          center: ['50%', '44%'],
          avoidLabelOverlap: true,
          itemStyle: { borderRadius: 6, borderColor: '#fff', borderWidth: 2 },
          label: { show: false },
          data: DATA.kpis.statusBreakdown.map((s) => ({
            name: s.label,
            value: s.count,
            key: s.key,
          })),
        },
      ],
    });
    chart.off('click');
    chart.on('click', (params) => {
      const map = {
        drafted: { filter: 'boss_todo' },
        undrafted: { status: 'draft_needed' },
        negotiating: { status: 'negotiating' },
        signed: { filter: 'signed' },
        other: { filter: 'deferred' },
      };
      goLedger(map[params.data.key] || { filter: 'all' });
      toast(`已筛选：${params.name}`);
    });
  }

  function renderTrend() {
    const chart = ensureChart('trendChart');
    if (!chart) return;
    const t = DATA.monthlyTrend;
    chart.setOption({
      color: ['#0f766e', '#f59e0b'],
      tooltip: { trigger: 'axis' },
      legend: { data: ['已签固定金额', '待签固定金额'], top: 0, textStyle: { fontSize: 11 } },
      grid: { left: 40, right: 16, top: 36, bottom: 28 },
      xAxis: { type: 'category', data: t.months, axisLine: { lineStyle: { color: '#cbd5e1' } } },
      yAxis: { type: 'value', name: '万元', splitLine: { lineStyle: { type: 'dashed', color: '#e2e8f0' } } },
      series: [
        { name: '已签固定金额', type: 'bar', barWidth: 14, data: t.signed, itemStyle: { borderRadius: [4, 4, 0, 0] } },
        {
          name: '待签固定金额',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: t.pending,
          areaStyle: { color: 'rgba(245,158,11,0.12)' },
        },
      ],
    });
  }

  function renderEntityChart(domId, interactive) {
    const chart = ensureChart(domId);
    if (!chart) return;
    chart.setOption({
      color: ['#0f766e', '#99f6e4'],
      tooltip: { trigger: 'axis' },
      legend: { data: ['已签', '待签'], top: 0, textStyle: { fontSize: 11 } },
      grid: { left: 70, right: 16, top: 36, bottom: 24 },
      xAxis: { type: 'value', splitLine: { lineStyle: { type: 'dashed', color: '#e2e8f0' } } },
      yAxis: { type: 'category', data: DATA.entities.map((e) => e.name).reverse() },
      series: [
        {
          name: '已签',
          type: 'bar',
          stack: 'total',
          barWidth: 16,
          data: [...DATA.entities.map((e) => e.signed)].reverse(),
          itemStyle: { borderRadius: [0, 0, 0, 0] },
        },
        {
          name: '待签',
          type: 'bar',
          stack: 'total',
          data: [...DATA.entities.map((e) => e.pending)].reverse(),
          itemStyle: { borderRadius: [0, 6, 6, 0] },
        },
      ],
    });
    if (interactive) {
      chart.off('click');
      chart.on('click', (params) => {
        state.selectedEntity = params.name;
        setView('entities');
        renderEntityPage();
        toast(`已筛选主体：${params.name}`);
      });
    }
  }

  function renderAlerts() {
    $('#alertChip').textContent = `预警 ${DATA.alerts.length}`;
    $('#alertList').innerHTML = DATA.alerts
      .map(
        (a) => `
      <article class="alert-item ${a.level}" data-alert="${a.id}">
        <div class="level">${a.level === 'high' ? '高优' : a.level === 'medium' ? '中优' : '提示'}</div>
        <strong>${a.title}</strong>
        <p>${a.desc}</p>
        <div class="alert-act">${a.action} →</div>
      </article>`
      )
      .join('');
  }

  function renderActivity() {
    $('#activityFeed').innerHTML = DATA.activities
      .map((a) => {
        const type =
          a.type === 'risk' ? 'risk' : a.type === 'signed' ? 'signed' : a.type === 'boss' ? 'boss' : '';
        return `
        <div class="tl-item" data-open="${a.contractId}">
          <div class="tl-dot ${type}"></div>
          <div class="tl-body">
            <div class="when">${a.time}</div>
            <div class="what">${a.text}</div>
            <div class="who">${a.actor}</div>
          </div>
        </div>`;
      })
      .join('');
  }

  function todoCard(c) {
    const handled = !!getHandled()[c.id];
    return `
      <article class="todo-card ${handled ? 'handled' : ''}" data-open="${c.id}">
        <strong>${c.shortName}</strong>
        <div class="fee">${feeShort(c)} · ${c.entity}</div>
        <div class="step">${c.nextStep}</div>
        ${tagHtml(c.tags)}
        <div class="todo-actions">
          <button class="btn" data-handle="${c.id}" type="button">${handled ? '撤销处理' : '今日已处理'}</button>
          <button class="btn" data-open="${c.id}" type="button">详情</button>
        </div>
      </article>`;
  }

  function renderTodoColumns(targetSel) {
    const groups = [
      { title: '优先处理', cls: 'priority', ids: DATA.bossTodos.priority },
      { title: '需要协调', cls: 'coord', ids: DATA.bossTodos.coordinate },
      { title: '内部跟进', cls: 'internal', ids: DATA.bossTodos.internal },
    ];
    $(targetSel).innerHTML = groups
      .map((g) => {
        const items = g.ids.map(byId).filter(Boolean);
        return `
        <div class="todo-col ${g.cls}">
          <h4>${g.title}<span>${items.length}</span></h4>
          ${items.map(todoCard).join('') || '<div class="empty">暂无</div>'}
        </div>`;
      })
      .join('');
  }

  function renderTodoSummary() {
    const handled = getHandled();
    const allIds = [
      ...DATA.bossTodos.priority,
      ...DATA.bossTodos.coordinate,
      ...DATA.bossTodos.internal,
    ];
    const done = allIds.filter((id) => handled[id]).length;
    $('#todoSummary').innerHTML = `
      <div class="todo-sum-card"><div class="n">${DATA.bossTodos.priority.length}</div><div class="l">优先签订</div></div>
      <div class="todo-sum-card"><div class="n">${DATA.bossTodos.coordinate.length}</div><div class="l">需要协调</div></div>
      <div class="todo-sum-card"><div class="n">${done}/${allIds.length}</div><div class="l">今日已处理</div></div>
    `;
    $('#todoBadge').textContent = String(
      DATA.bossTodos.priority.length + DATA.bossTodos.coordinate.length
    );
  }

  function renderLedger() {
    const rows = filteredContracts();
    const pins = getPins();
    $('#resultCount').textContent = `当前显示 ${rows.length} / ${DATA.contracts.length} 条`;
    $$('#filterTabs .tab').forEach((t) =>
      t.classList.toggle('active', t.dataset.filter === state.filter)
    );
    $('#statusSelect').value = state.status;
    $('#favOnlyBtn').classList.toggle('btn-primary', state.favOnly);
    $('#favOnlyBtn').textContent = state.favOnly ? '收藏中' : '仅看收藏';

    $$('th.sortable').forEach((th) => {
      th.classList.toggle('asc', state.sortKey === th.dataset.sort && state.sortDir === 'asc');
      th.classList.toggle('desc', state.sortKey === th.dataset.sort && state.sortDir === 'desc');
    });

    if (!rows.length) {
      $('#ledgerBody').innerHTML = `<tr><td colspan="8"><div class="empty">没有匹配的合同记录</div></td></tr>`;
      return;
    }

    $('#ledgerBody').innerHTML = rows
      .map(
        (c) => `
      <tr data-open="${c.id}" class="${state.selectedId === c.id ? 'active-row' : ''}">
        <td><button class="pin-btn ${pins[c.id] ? 'on' : ''}" data-pin="${c.id}" type="button" title="收藏">${pins[c.id] ? '★' : '☆'}</button></td>
        <td>
          <strong>${c.shortName}</strong>
          <div class="tag-row"><span class="tag">${c.region}</span></div>
        </td>
        <td>
          ${c.project}
          <div class="tag-row"><span class="tag">${c.category}</span></div>
        </td>
        <td>${feeShort(c)}</td>
        <td>${c.entity}</td>
        <td>${statusBadge(c.status)}</td>
        <td>${c.follower}</td>
        <td>${c.nextStep}</td>
      </tr>`
      )
      .join('');
  }

  function renderEntityPage() {
    renderEntityChart('entityPageChart', true);
    const total = DATA.entities.reduce((s, e) => s + e.total, 0);
    $('#entityTotal').textContent = `${total.toFixed(1)} 万元`;

    const names = ['全部', ...DATA.entities.map((e) => e.name)];
    $('#entityTabs').innerHTML = names
      .map(
        (n) =>
          `<button class="tab ${state.selectedEntity === n ? 'active' : ''}" data-entity="${n}" type="button">${n}</button>`
      )
      .join('');

    const shown = DATA.contracts.filter((c) => {
      if (state.selectedEntity === '全部') return c.entity && c.entity !== '—';
      if (state.selectedEntity === '待明确主体') return String(c.entity).includes('待明确');
      return c.entity === state.selectedEntity;
    });

    $('#entityContracts').innerHTML =
      shown
        .map(
          (c) => `
      <article class="mini-card" data-open="${c.id}">
        <strong>${c.shortName}</strong>
        <span>${feeShort(c)} · ${STATUS_MAP[c.status]?.label || c.status}</span>
      </article>`
        )
        .join('') || '<div class="empty">该主体下暂无合同</div>';
  }

  function renderWorkbench() {
    const doneMap = loadJson(TASK_KEY, {});
    const total = DATA.employeeTasks.length;
    const done = DATA.employeeTasks.filter((t) => doneMap[t.id]).length;
    const todayLeft = DATA.employeeTasks.filter((t) => t.due === '今日' && !doneMap[t.id]).length;
    const pins = getPins();
    const pinned = DATA.contracts.filter((c) => pins[c.id]);

    $('#taskBadge').textContent = String(total - done);
    $('#workbenchStats').innerHTML = `
      <div class="stat-card">
        <div><div class="n">${todayLeft}</div><div class="l">今日待办未完成</div></div>
        ${ringSvg(Math.round((done / total) * 100))}
      </div>
      <div class="stat-card">
        <div><div class="n">${pinned.length}</div><div class="l">我收藏的合同</div></div>
        <button class="btn" data-jump="ledger" type="button">去台账</button>
      </div>
      <div class="stat-card">
        <div><div class="n">${DATA.alerts.filter((a) => a.level === 'high').length}</div><div class="l">高优风险待处理</div></div>
        <button class="btn" data-jump="dashboard" type="button">看预警</button>
      </div>
    `;

    $('#taskList').innerHTML = DATA.employeeTasks
      .map((t) => {
        const isDone = !!doneMap[t.id];
        return `
        <label class="task ${isDone ? 'done' : ''}">
          <input type="checkbox" data-task="${t.id}" ${isDone ? 'checked' : ''} />
          <div>
            <div class="task-title">${t.title}</div>
            <div class="task-meta">${t.type} · ${t.due}</div>
          </div>
          <span class="badge ${isDone ? 'badge-signed' : 'badge-pending'}">${isDone ? '已完成' : '待完成'}</span>
        </label>`;
      })
      .join('');

    const quick = [
      { title: '待章总确认签订', filter: 'boss_todo', desc: '优先推进合同' },
      { title: '正常内部跟进', filter: 'normal', desc: '正泰回传、富田拟定等' },
      { title: '暂缓 / 终止事项', filter: 'deferred', desc: '避免重复投入' },
      { title: '已签订归档', filter: 'signed', desc: '众邦机电等' },
    ];
    $('#quickLinks').innerHTML = quick
      .map(
        (q) => `
      <article class="mini-card" data-quick="${q.filter}">
        <strong>${q.title}</strong>
        <span>${q.desc}</span>
      </article>`
      )
      .join('');

    const focus = [
      ...DATA.bossTodos.priority.slice(0, 3),
      'c18',
      'c06',
    ]
      .map(byId)
      .filter(Boolean);
    $('#focusList').innerHTML =
      `<div class="panel-hd" style="padding:0 0 8px"><h3 style="font-size:.9rem;margin:0">今日重点跟进</h3></div>` +
      focus
        .map(
          (c) => `
      <div class="focus-item" data-open="${c.id}">
        <span>${c.shortName} · ${c.nextStep}</span>
        ${statusBadge(c.status)}
      </div>`
        )
        .join('');
  }

  function openModal(id) {
    const c = byId(id);
    if (!c) return;
    state.selectedId = id;
    const pinned = !!getPins()[id];
    $('#modalTitle').textContent = c.shortName;
    $('#modalCompany').textContent = c.company;
    $('#modalPinBtn').textContent = pinned ? '取消收藏' : '收藏';
    $('#modalBody').innerHTML = `
      <div class="detail-item"><div class="k">项目</div><div class="v">${c.project}</div></div>
      <div class="detail-item"><div class="k">类别</div><div class="v">${c.category}</div></div>
      <div class="detail-item"><div class="k">地区</div><div class="v">${c.region}</div></div>
      <div class="detail-item"><div class="k">状态</div><div class="v">${statusBadge(c.status)}</div></div>
      <div class="detail-item"><div class="k">服务费</div><div class="v">${feeText(c)}</div></div>
      <div class="detail-item"><div class="k">签约主体</div><div class="v">${c.entity}</div></div>
      <div class="detail-item"><div class="k">跟进人</div><div class="v">${c.follower}</div></div>
      <div class="detail-item"><div class="k">下一步</div><div class="v">${c.nextStep}</div></div>
      <div class="detail-item full"><div class="k">备注</div><div class="v">${c.notes}</div></div>
      <div class="detail-item full"><div class="k">标签</div><div class="v">${tagHtml(c.tags) || '—'}</div></div>
    `;

    const tl = DATA.timelines[id] || [
      { date: '—', text: c.notes || '暂无更细时间线，可在飞书落地后自动生成' },
    ];
    $('#modalTimeline').innerHTML = tl
      .map(
        (item, idx) => `
      <div class="tl-item">
        <div class="tl-dot ${idx === tl.length - 1 ? 'boss' : ''}"></div>
        <div class="tl-body">
          <div class="when">${item.date}</div>
          <div class="what">${item.text}</div>
        </div>
      </div>`
      )
      .join('');

    $('#modal').classList.add('open');
    $('#modal').setAttribute('aria-hidden', 'false');
    if (state.view === 'ledger') renderLedger();
  }

  function closeModal() {
    $('#modal').classList.remove('open');
    $('#modal').setAttribute('aria-hidden', 'true');
  }

  function goLedger({ filter, status, query } = {}) {
    if (filter) state.filter = filter;
    if (status) state.status = status;
    if (query != null) {
      state.query = query;
      $('#searchInput').value = query;
    }
    setView('ledger');
    renderLedger();
  }

  function setRole(role) {
    state.role = role;
    document.querySelector('.app').classList.toggle('role-staff', role === 'staff');
    $$('#roleSwitch .role-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.role === role)
    );
    if (role === 'staff') setView('workbench');
    else setView('dashboard');
    toast(role === 'staff' ? '已切换员工视图' : '已切换老板视图');
  }

  function setView(view) {
    state.view = view;
    $$('.nav-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === view));
    $$('.view').forEach((el) => el.classList.toggle('active', el.id === `view-${view}`));
    const meta = VIEW_META[view];
    $('#viewTitle').textContent = meta.title;
    $('#viewSub').textContent = meta.sub;
    $('#sidebar').classList.remove('open');

    if (view === 'dashboard') {
      renderDashboard();
    }
    if (view === 'ledger') renderLedger();
    if (view === 'entities') renderEntityPage();
    if (view === 'workbench') renderWorkbench();
    if (view === 'todos') {
      renderTodoSummary();
      renderTodoColumns('#bossTodoFull');
    }
    requestAnimationFrame(() => Object.values(charts).forEach((c) => c.resize()));
  }

  function renderDashboard() {
    renderKpis();
    renderFunnel();
    renderDonut();
    renderTrend();
    renderEntityChart('entityChart', true);
    renderAlerts();
    renderActivity();
    renderTodoColumns('#dashboardTodos');
  }

  function buildSummary() {
    const k = DATA.kpis;
    return [
      `【${DATA.meta.brand} · ${DATA.meta.product} ${DATA.meta.version}】`,
      `截至 ${DATA.meta.asOf}`,
      `涉及事项 ${k.totalItems} 项｜已盖章 ${k.signedCount} 项｜待推进 ${k.advancingCount} 项｜暂缓及其他 ${k.deferredCount} 项`,
      `已签固定金额 ${k.signedFixedWan} 万｜待签固定金额 ${k.pendingFixedWan} 万`,
      '',
      '【高优预警】',
      ...DATA.alerts.filter((a) => a.level === 'high').map((a) => `- ${a.title}`),
      '',
      '【章总优先处理】',
      ...DATA.bossTodos.priority.map((id) => {
        const c = byId(id);
        return `- ${c.shortName}｜${feeShort(c)}｜${c.entity}｜${c.nextStep}`;
      }),
      '',
      DATA.meta.disclaimer,
    ].join('\n');
  }

  async function copySummary() {
    const text = buildSummary();
    try {
      await navigator.clipboard.writeText(text);
      toast('经营摘要已复制');
    } catch {
      window.prompt('复制以下经营摘要：', text);
    }
  }

  function exportCsv() {
    const rows = filteredContracts();
    const header = [
      '企业简称',
      '企业全称',
      '地区',
      '类别',
      '项目',
      '服务费',
      '签约主体',
      '状态',
      '跟进人',
      '下一步',
      '备注',
    ];
    const lines = [header.join(',')];
    rows.forEach((c) => {
      const cols = [
        c.shortName,
        c.company,
        c.region,
        c.category,
        c.project,
        feeText(c),
        c.entity,
        STATUS_MAP[c.status]?.label || c.status,
        c.follower,
        c.nextStep,
        c.notes,
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
      lines.push(cols.join(','));
    });
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `合同台账_${DATA.meta.asOf}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast(`已导出 ${rows.length} 条`);
  }

  function buildCmdItems(q) {
    const query = (q || '').trim().toLowerCase();
    const navItems = [
      { type: '页面', title: '经营驾驶舱', desc: '总览看板', run: () => setView('dashboard') },
      { type: '页面', title: '章总待办', desc: '老板行动清单', run: () => setView('todos') },
      { type: '页面', title: '合同台账', desc: '全部合同', run: () => setView('ledger') },
      { type: '页面', title: '签约主体', desc: '收入落点', run: () => setView('entities') },
      { type: '页面', title: '员工工作台', desc: '今日任务', run: () => setView('workbench') },
      { type: '动作', title: '复制经营摘要', desc: '发给章总', run: copySummary },
      { type: '动作', title: '导出当前台账 CSV', desc: '按筛选结果', run: exportCsv },
    ];
    const contracts = DATA.contracts.map((c) => ({
      type: '合同',
      title: c.shortName,
      desc: `${c.project} · ${STATUS_MAP[c.status]?.label}`,
      run: () => openModal(c.id),
    }));
    const alerts = DATA.alerts.map((a) => ({
      type: '预警',
      title: a.title,
      desc: a.desc,
      run: () => handleAlert(a.id),
    }));
    return [...navItems, ...contracts, ...alerts].filter((item) => {
      if (!query) return true;
      return `${item.type} ${item.title} ${item.desc}`.toLowerCase().includes(query);
    });
  }

  function renderCmdList() {
    state.cmdItems = buildCmdItems($('#cmdInput').value);
    if (state.cmdIndex >= state.cmdItems.length) state.cmdIndex = 0;
    $('#cmdList').innerHTML = state.cmdItems.length
      ? state.cmdItems
          .map(
            (item, i) => `
      <div class="cmd-item ${i === state.cmdIndex ? 'active' : ''}" data-cmd="${i}">
        <div class="left"><strong>${item.title}</strong><span>${item.desc}</span></div>
        <div class="right">${item.type}</div>
      </div>`
          )
          .join('')
      : '<div class="empty">无匹配结果</div>';
  }

  function openCmd() {
    $('#cmdPalette').classList.add('open');
    $('#cmdPalette').setAttribute('aria-hidden', 'false');
    $('#cmdInput').value = '';
    state.cmdIndex = 0;
    renderCmdList();
    setTimeout(() => $('#cmdInput').focus(), 30);
  }

  function closeCmd() {
    $('#cmdPalette').classList.remove('open');
    $('#cmdPalette').setAttribute('aria-hidden', 'true');
  }

  function runCmd(index) {
    const item = state.cmdItems[index];
    if (!item) return;
    closeCmd();
    item.run();
  }

  function handleAlert(id) {
    const a = DATA.alerts.find((x) => x.id === id);
    if (!a) return;
    if (a.openId) openModal(a.openId);
    else if (a.jump) setView(a.jump);
    else if (a.contractIds) goLedger({ filter: 'boss_todo' });
  }

  function tickClock() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    $('#liveClock').textContent = `本地时间 ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  }

  function bindEvents() {
    $('#nav').addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-btn');
      if (!btn) return;
      setView(btn.dataset.view);
    });

    $('#roleSwitch').addEventListener('click', (e) => {
      const btn = e.target.closest('.role-btn');
      if (!btn) return;
      setRole(btn.dataset.role);
    });

    $('#menuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
    $('#cmdOpenBtn').addEventListener('click', openCmd);
    $('#refreshBtn').addEventListener('click', () => {
      renderDashboard();
      renderTodoSummary();
      renderLedger();
      toast('看板已刷新');
    });
    $('#favOnlyBtn').addEventListener('click', () => {
      state.favOnly = !state.favOnly;
      localStorage.setItem(FAV_ONLY_KEY, state.favOnly ? '1' : '0');
      if (state.view !== 'ledger') setView('ledger');
      else renderLedger();
      toast(state.favOnly ? '仅显示收藏合同' : '已显示全部合同');
    });
    $('#clearFilterBtn').addEventListener('click', () => {
      state.filter = 'all';
      state.status = 'all';
      state.query = '';
      state.sortKey = null;
      $('#searchInput').value = '';
      renderLedger();
      toast('筛选已清空');
    });

    document.addEventListener('click', (e) => {
      const jump = e.target.closest('[data-jump]');
      if (jump) {
        setView(jump.dataset.jump);
        return;
      }

      const kpi = e.target.closest('[data-kpi]');
      if (kpi) {
        const key = kpi.dataset.kpi;
        if (key === 'signed') goLedger({ filter: 'signed' });
        else if (key === 'advancing') goLedger({ filter: 'boss_todo' });
        else if (key === 'deferred') goLedger({ filter: 'deferred' });
        else if (key === 'boss') setView('todos');
        else goLedger({ filter: 'all' });
        toast('已从指标下钻');
        return;
      }

      const alert = e.target.closest('[data-alert]');
      if (alert) {
        handleAlert(alert.dataset.alert);
        return;
      }

      const handle = e.target.closest('[data-handle]');
      if (handle) {
        e.stopPropagation();
        const id = handle.dataset.handle;
        const map = getHandled();
        map[id] = !map[id];
        saveJson(HANDLED_KEY, map);
        renderTodoColumns('#dashboardTodos');
        renderTodoColumns('#bossTodoFull');
        renderTodoSummary();
        toast(map[id] ? '已标记今日处理' : '已撤销处理');
        return;
      }

      const pin = e.target.closest('[data-pin]');
      if (pin) {
        e.stopPropagation();
        togglePin(pin.dataset.pin);
        renderLedger();
        renderWorkbench();
        return;
      }

      const open = e.target.closest('[data-open]');
      if (open) {
        openModal(open.dataset.open);
        return;
      }

      const quick = e.target.closest('[data-quick]');
      if (quick) {
        goLedger({ filter: quick.dataset.quick });
        return;
      }

      const ent = e.target.closest('[data-entity]');
      if (ent) {
        state.selectedEntity = ent.dataset.entity;
        renderEntityPage();
      }

      const cmdItem = e.target.closest('[data-cmd]');
      if (cmdItem) runCmd(Number(cmdItem.dataset.cmd));
    });

    $('#filterTabs').addEventListener('click', (e) => {
      const tab = e.target.closest('.tab');
      if (!tab) return;
      state.filter = tab.dataset.filter;
      renderLedger();
    });

    $('#statusSelect').addEventListener('change', (e) => {
      state.status = e.target.value;
      renderLedger();
    });

    $('#searchInput').addEventListener('input', (e) => {
      state.query = e.target.value;
      renderLedger();
    });

    document.querySelector('#view-ledger thead').addEventListener('click', (e) => {
      const th = e.target.closest('[data-sort]');
      if (!th) return;
      const key = th.dataset.sort;
      if (state.sortKey === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      else {
        state.sortKey = key;
        state.sortDir = 'asc';
      }
      renderLedger();
    });

    $('#copySummaryBtn').addEventListener('click', copySummary);
    $('#exportCsvBtn').addEventListener('click', exportCsv);
    $('#modalClose').addEventListener('click', closeModal);
    $('#modalPinBtn').addEventListener('click', () => {
      if (!state.selectedId) return;
      const on = togglePin(state.selectedId);
      $('#modalPinBtn').textContent = on ? '取消收藏' : '收藏';
      renderLedger();
      renderWorkbench();
    });
    $('#modalLedgerBtn').addEventListener('click', () => {
      if (!state.selectedId) return;
      const c = byId(state.selectedId);
      closeModal();
      goLedger({ filter: 'all', query: c.shortName });
    });
    $('#modal').addEventListener('click', (e) => {
      if (e.target === $('#modal')) closeModal();
    });
    $('#cmdPalette').addEventListener('click', (e) => {
      if (e.target === $('#cmdPalette')) closeCmd();
    });
    $('#cmdInput').addEventListener('input', () => {
      state.cmdIndex = 0;
      renderCmdList();
    });

    document.addEventListener('keydown', (e) => {
      const cmdOpen = $('#cmdPalette').classList.contains('open');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        cmdOpen ? closeCmd() : openCmd();
        return;
      }
      if (e.key === 'Escape') {
        if (cmdOpen) closeCmd();
        else closeModal();
        return;
      }
      if (!cmdOpen) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.cmdIndex = Math.min(state.cmdIndex + 1, state.cmdItems.length - 1);
        renderCmdList();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.cmdIndex = Math.max(state.cmdIndex - 1, 0);
        renderCmdList();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        runCmd(state.cmdIndex);
      }
    });

    document.addEventListener('change', (e) => {
      const input = e.target.closest('[data-task]');
      if (!input) return;
      const map = loadJson(TASK_KEY, {});
      map[input.dataset.task] = input.checked;
      saveJson(TASK_KEY, map);
      renderWorkbench();
      toast(input.checked ? '任务已完成' : '已恢复为待办');
    });

    window.addEventListener('resize', () => {
      Object.values(charts).forEach((c) => c.resize());
    });
  }

  function init() {
    disposeUnused();
    $('#asOfLabel').textContent = DATA.meta.asOf;
    $('#itemCountChip').textContent = `涉及事项 ${DATA.kpis.totalItems} 项`;
    $('#disclaimer').textContent = DATA.meta.disclaimer;
    renderTodoSummary();
    renderDashboard();
    renderTodoColumns('#bossTodoFull');
    renderLedger();
    renderEntityPage();
    renderWorkbench();
    bindEvents();
    tickClock();
    setInterval(tickClock, 1000);
    if (typeof echarts === 'undefined') {
      toast('图表库加载失败，基础交互仍可用', 'warn');
    }
  }

  init();
})();
