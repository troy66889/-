(() => {
  'use strict';

  const PAGE_SIZE = 120;

  const state = {
    data: null,
    market: 'all',
    sources: new Set(),
    topics: new Set(),
    query: '',
    limit: PAGE_SIZE,
  };

  const el = {
    updated: document.getElementById('updated'),
    themeBtn: document.getElementById('themeBtn'),
    marketBtns: document.querySelectorAll('.seg button'),
    q: document.getElementById('q'),
    sourceChips: document.getElementById('sourceChips'),
    topicChips: document.getElementById('topicChips'),
    resultInfo: document.getElementById('resultInfo'),
    feed: document.getElementById('feed'),
    moreBtn: document.getElementById('moreBtn'),
    statusList: document.getElementById('statusList'),
  };

  // ---------- 小工具 ----------

  function h(tag, props, ...kids) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key === 'style') node.setAttribute('style', value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return node;
  }

  const TZ = 'Asia/Taipei';
  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const timeFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const weekFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, weekday: 'short' });

  const dayKey = (date) => dayFmt.format(date); // 例如 2026-11-19
  const isHttp = (url) => /^https?:\/\//i.test(url);

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  // ---------- 載入資料 ----------

  async function load() {
    try {
      const response = await fetch('news.json?t=' + Date.now(), { cache: 'no-store' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      data.items = (data.items || []).map((item) => ({
        ...item,
        tags: item.tags || [],
        date: new Date(item.published),
      }));
      data.sourceMap = new Map((data.sources || []).map((s) => [s.id, s]));
      state.data = data;
      renderUpdated();
      renderStatus();
      renderAll();
    } catch (error) {
      el.updated.textContent = '資料載入失敗';
      clearNode(el.feed);
      el.feed.append(
        h('div', { class: 'empty' },
          h('strong', { text: '無法載入新聞資料' }),
          '請確認網站已部署，並到 GitHub 的 Actions 分頁手動執行一次「Update news」。'
        )
      );
    }
  }

  function renderUpdated() {
    const stamp = state.data.generated_at;
    if (!stamp) {
      el.updated.textContent = '尚未抓取資料';
      return;
    }
    const date = new Date(stamp);
    el.updated.textContent = `資料更新於 ${dayFmt.format(date).replace(/-/g, '/')} ${timeFmt.format(date)}（台灣時間）`;
  }

  function renderStatus() {
    clearNode(el.statusList);
    const status = state.data.status || {};
    for (const source of state.data.sources || []) {
      const info = status[source.id] || {};
      let text;
      let cls = '';
      if (info.state === 'ok') {
        text = `成功，本次保留 ${info.count} 則`;
      } else if (info.state === 'error') {
        const last = info.last_success ? `；最近一次成功：${dayFmt.format(new Date(info.last_success)).replace(/-/g, '/')}` : '；尚未成功過';
        text = `失敗：${info.error || '未知錯誤'}${last}`;
        cls = 'state-error';
      } else {
        text = '未啟用' + (source.note ? `（${source.note}）` : '');
      }
      el.statusList.append(h('li', null, h('b', { text: source.name }), h('span', { class: cls, text })));
    }
  }

  // ---------- 篩選 ----------

  function sourceName(id) {
    const source = state.data.sourceMap.get(id);
    return source ? source.name : id;
  }

  function matches(item) {
    if (state.market !== 'all' && item.market !== state.market) return false;
    if (state.sources.size && !state.sources.has(item.source)) return false;
    if (state.topics.size && !item.tags.some((tag) => state.topics.has(tag))) return false;
    if (state.query) {
      const haystack = `${item.title} ${sourceName(item.source)} ${item.tags.join(' ')}`.toLowerCase();
      if (!state.query.split(/\s+/).every((term) => haystack.includes(term))) return false;
    }
    return true;
  }

  function hasFilters() {
    return state.market !== 'all' || state.sources.size > 0 || state.topics.size > 0 || state.query !== '';
  }

  function clearFilters() {
    state.market = 'all';
    state.sources.clear();
    state.topics.clear();
    state.query = '';
    state.limit = PAGE_SIZE;
    el.q.value = '';
    renderAll();
  }

  // ---------- 畫面 ----------

  function toggle(set, value) {
    if (set.has(value)) set.delete(value);
    else set.add(value);
    state.limit = PAGE_SIZE;
    renderAll();
  }

  function renderChips() {
    const items = state.data.items.filter((item) => state.market === 'all' || item.market === state.market);

    // 來源
    const sourceCounts = new Map();
    for (const item of items) sourceCounts.set(item.source, (sourceCounts.get(item.source) || 0) + 1);
    const visibleSources = (state.data.sources || []).filter(
      (s) => s.enabled && (state.market === 'all' || s.market === state.market)
    );
    for (const id of [...state.sources]) {
      if (!visibleSources.some((s) => s.id === id)) state.sources.delete(id);
    }
    clearNode(el.sourceChips);
    for (const source of visibleSources) {
      el.sourceChips.append(
        h('button', {
          class: 'chip',
          type: 'button',
          style: `--src:${source.color}`,
          'aria-pressed': String(state.sources.has(source.id)),
          onclick: () => toggle(state.sources, source.id),
        },
          h('span', { class: 'dot', 'aria-hidden': 'true' }),
          source.name,
          h('span', { class: 'count', text: sourceCounts.get(source.id) || 0 })
        )
      );
    }

    // 主題
    const topicCounts = new Map();
    for (const item of items) for (const tag of item.tags) topicCounts.set(tag, (topicCounts.get(tag) || 0) + 1);
    for (const tag of [...state.topics]) {
      if (!topicCounts.has(tag)) state.topics.delete(tag);
    }
    clearNode(el.topicChips);
    const sortedTopics = [...topicCounts.entries()].sort((a, b) => b[1] - a[1]);
    if (!sortedTopics.length) {
      el.topicChips.append(h('span', { class: 'row-label', text: '目前沒有主題標籤' }));
    }
    for (const [tag, count] of sortedTopics) {
      el.topicChips.append(
        h('button', {
          class: 'chip',
          type: 'button',
          'aria-pressed': String(state.topics.has(tag)),
          onclick: () => toggle(state.topics, tag),
        }, tag, h('span', { class: 'count', text: count }))
      );
    }

    el.marketBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.market === state.market)));
  }

  function dayLabel(key, date) {
    const today = dayKey(new Date());
    const yesterday = dayKey(new Date(Date.now() - 86400000));
    const parts = dayFmt.formatToParts(date);
    const month = Number(parts.find((p) => p.type === 'month').value);
    const day = Number(parts.find((p) => p.type === 'day').value);
    return {
      num: day,
      sub: `${month}月 ${weekFmt.format(date)}`,
      flag: key === today ? '今天' : key === yesterday ? '昨天' : '',
    };
  }

  function renderFeed() {
    const all = state.data.items;
    const list = all.filter(matches);
    const shown = list.slice(0, state.limit);

    el.resultInfo.textContent = list.length
      ? `共 ${list.length} 則新聞${hasFilters() ? '（已套用篩選）' : ''}`
      : '';

    clearNode(el.feed);

    if (!all.length) {
      el.feed.append(
        h('div', { class: 'empty' },
          h('strong', { text: '還沒有新聞資料' }),
          '請到 GitHub 的 Actions 分頁，手動執行一次「Update news」，約一分鐘後重新整理本頁。'
        )
      );
      el.moreBtn.hidden = true;
      return;
    }

    if (!list.length) {
      el.feed.append(
        h('div', { class: 'empty' },
          h('strong', { text: '沒有符合條件的新聞' }),
          '換個關鍵字，或清除篩選條件再試一次。',
          h('div', null, h('button', { class: 'ghost-btn', type: 'button', onclick: clearFilters, text: '清除篩選' }))
        )
      );
      el.moreBtn.hidden = true;
      return;
    }

    const groups = [];
    for (const item of shown) {
      const key = dayKey(item.date);
      let group = groups[groups.length - 1];
      if (!group || group.key !== key) {
        group = { key, date: item.date, items: [] };
        groups.push(group);
      }
      group.items.push(item);
    }

    for (const group of groups) {
      const label = dayLabel(group.key, group.date);
      el.feed.append(
        h('section', { class: 'day', 'aria-label': `${group.key} 的新聞` },
          h('div', { class: 'day-head' },
            h('div', { class: 'day-num', text: label.num }),
            h('div', { class: 'day-sub' }, label.sub, label.flag && [' ', h('span', { class: 'day-flag', text: label.flag })])
          ),
          h('div', { class: 'grid' }, group.items.map(renderCard))
        )
      );
    }

    const remaining = list.length - shown.length;
    el.moreBtn.hidden = remaining <= 0;
    if (remaining > 0) el.moreBtn.textContent = `顯示更多（還有 ${remaining} 則）`;
  }

  function renderCard(item) {
    const source = state.data.sourceMap.get(item.source);
    const href = isHttp(item.link) ? item.link : null;
    return h('article', { class: 'card', style: `--src:${source ? source.color : 'transparent'}` },
      h('div', { class: 'card-meta' },
        h('span', { text: sourceName(item.source) }),
        h('time', { datetime: item.published, text: timeFmt.format(item.date) })
      ),
      h('h2', { class: 'card-title' },
        h('a', { href, target: '_blank', rel: 'noopener noreferrer', text: item.title })
      ),
      item.tags.length > 0 && h('div', { class: 'tags' },
        item.tags.map((tag) =>
          h('button', {
            class: 'tag',
            type: 'button',
            'aria-pressed': String(state.topics.has(tag)),
            onclick: () => toggle(state.topics, tag),
            text: tag,
          })
        )
      )
    );
  }

  function renderAll() {
    renderChips();
    renderFeed();
  }

  // ---------- 事件 ----------

  el.marketBtns.forEach((btn) =>
    btn.addEventListener('click', () => {
      state.market = btn.dataset.market;
      state.limit = PAGE_SIZE;
      renderAll();
    })
  );

  let timer;
  el.q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.query = el.q.value.trim().toLowerCase();
      state.limit = PAGE_SIZE;
      if (state.data) renderFeed();
    }, 150);
  });

  el.moreBtn.addEventListener('click', () => {
    state.limit += PAGE_SIZE;
    renderFeed();
  });

  // ---------- 深色模式 ----------

  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function currentTheme() {
    const set = document.documentElement.getAttribute('data-theme');
    return set || (darkQuery.matches ? 'dark' : 'light');
  }

  function syncThemeBtn() {
    el.themeBtn.textContent = currentTheme() === 'dark' ? '切換淺色' : '切換深色';
  }

  el.themeBtn.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (e) { /* 忽略 */ }
    syncThemeBtn();
  });

  darkQuery.addEventListener('change', syncThemeBtn);
  syncThemeBtn();

  load();
})();
