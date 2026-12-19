/* ===========================================================
   文章列表渲染
   - 首页 #homePosts：最新 3 篇
   - 文章页 #allPosts：全部，并按分类重建筛选按钮
   取不到接口时保持页面里的静态卡片不变（静态托管/离线可用）
   =========================================================== */
(function () {
  'use strict';

  var COVERS = ['cov-a', 'cov-b', 'cov-c'];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function card(a, i) {
    var cover = COVERS[i % COVERS.length];
    var href = '/article/' + encodeURIComponent(a.id);
    return '<a class="post-card" href="' + href + '" data-tag="' + esc(a.tag || '') + '">' +
      '<div class="post-cover ' + cover + '"><span class="pc-tag">' + esc(a.tag || '文章') + '</span></div>' +
      '<div class="post-body">' +
      '<p class="post-date">' + esc(fmtDate(a.created_at)) + '</p>' +
      '<h3 class="post-title">' + esc(a.title) + '</h3>' +
      '<p class="post-summary">' + esc(a.summary || '') + '</p>' +
      '<span class="post-more">阅读全文 →</span>' +
      '</div></a>';
  }

  function rebuildFilter(items) {
    var bar = document.getElementById('tagFilter');
    if (!bar) return;
    var tags = [];
    items.forEach(function (a) {
      if (a.tag && tags.indexOf(a.tag) < 0) tags.push(a.tag);
    });
    if (!tags.length) return;

    var html = '<button type="button" class="pick-btn is-on" data-tag="全部">全部</button>';
    tags.forEach(function (t) {
      html += '<button type="button" class="pick-btn" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
    });
    bar.innerHTML = html;
  }

  function render() {
    var home = document.getElementById('homePosts');
    var all = document.getElementById('allPosts');
    if (!home && !all) return;

    fetch('/api/articles', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.items || !data.items.length) return;
        var items = data.items;

        if (home) {
          home.innerHTML = items.slice(0, 3).map(card).join('');
        }
        if (all) {
          all.innerHTML = items.map(card).join('');
          rebuildFilter(items);
        }
      })
      .catch(function () { /* 保持静态内容 */ });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render);
  } else {
    render();
  }
})();
