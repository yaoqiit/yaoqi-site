/* ===========================================================
   文章板块：Markdown 渲染 + 列表/详情页面逻辑
   =========================================================== */
(function () {
  'use strict';

  /* ---------------- 安全转义 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------- 行内格式 ---------------- */
  function inline(text) {
    var s = text;
    // 行内代码先处理，避免内部被当成粗体
    s = s.replace(/`([^`]+)`/g, function (_, code) {
      return '<code>' + code + '</code>';
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // 链接：[文字](http...) —— 只允许 http/https，防 javascript:
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (_, label, url) {
      return '<a href="' + url + '" target="_blank" rel="noopener nofollow">' + label + '</a>';
    });
    return s;
  }

  /* ---------------- 迷你 Markdown 渲染器 ---------------- */
  function mdToHtml(md) {
    var src = esc(String(md || '')).replace(/\r\n/g, '\n');
    var lines = src.split('\n');
    var out = [];
    var para = [];
    var inList = false;

    function flushPara() {
      if (para.length) {
        out.push('<p>' + inline(para.join(' ')) + '</p>');
        para = [];
      }
    }
    function closeList() {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
    }

    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();

      if (!t) { flushPara(); closeList(); continue; }

      if (/^###\s+/.test(t)) { flushPara(); closeList(); out.push('<h4>' + inline(t.replace(/^###\s+/, '')) + '</h4>'); continue; }
      if (/^##\s+/.test(t)) { flushPara(); closeList(); out.push('<h3>' + inline(t.replace(/^##\s+/, '')) + '</h3>'); continue; }
      if (/^#\s+/.test(t)) { flushPara(); closeList(); out.push('<h3>' + inline(t.replace(/^#\s+/, '')) + '</h3>'); continue; }

      if (/^&gt;\s?/.test(t)) {
        flushPara(); closeList();
        out.push('<blockquote>' + inline(t.replace(/^&gt;\s?/, '')) + '</blockquote>');
        continue;
      }

      if (/^[-*]\s+/.test(t)) {
        flushPara();
        if (!inList) { out.push('<ul>'); inList = true; }
        out.push('<li>' + inline(t.replace(/^[-*]\s+/, '')) + '</li>');
        continue;
      }

      para.push(t);
    }

    flushPara();
    closeList();
    return out.join('');
  }

  /* ---------------- 工具 ---------------- */
  var TAG_STYLE = {
    '行业观察': 'cov-a',
    '经营干货': 'cov-b',
    '运营方法': 'cov-c',
    '案例复盘': 'cov-d'
  };

  function coverClass(tag) {
    return TAG_STYLE[tag] || 'cov-a';
  }

  function fmtDate(v) {
    if (!v) return '';
    var d = new Date(v);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function skeleton(n) {
    var html = '';
    for (var i = 0; i < n; i++) {
      html += '<div class="post-card is-loading"><div class="post-cover"></div>' +
        '<div class="post-body"><span class="sk sk-s"></span><span class="sk sk-t"></span><span class="sk sk-t2"></span></div></div>';
    }
    return html;
  }

  function cardHtml(a) {
    var tag = a.tag || '行业观察';
    return '<a class="post-card" href="article.html?id=' + encodeURIComponent(a.id) + '">' +
      '<div class="post-cover ' + coverClass(tag) + '"><span class="pc-tag">' + esc(tag) + '</span></div>' +
      '<div class="post-body">' +
        '<p class="post-date">' + esc(fmtDate(a.created_at)) + '</p>' +
        '<h3 class="post-title">' + esc(a.title) + '</h3>' +
        '<p class="post-summary">' + esc(a.summary || '') + '</p>' +
        '<span class="post-more">阅读全文 →</span>' +
      '</div></a>';
  }

  function emptyHtml(text) {
    return '<div class="post-empty"><p>' + esc(text) + '</p></div>';
  }

  /* ---------------- 首页：最新文章 ---------------- */
  var homeBox = document.getElementById('homePosts');
  if (homeBox) {
    var limit = parseInt(homeBox.getAttribute('data-limit'), 10) || 3;
    homeBox.innerHTML = skeleton(limit);
    YQ.listPublished({ limit: limit })
      .then(function (res) {
        if (res.error) throw res.error;
        var rows = res.data || [];
        homeBox.innerHTML = rows.length ? rows.map(cardHtml).join('') : emptyHtml('文章正在整理中，很快上线。');
      })
      .catch(function () {
        homeBox.innerHTML = emptyHtml('文章暂时加载不出来，稍后再试，或直接打电话问我。');
      });
  }

  /* ---------------- 文章列表页 ---------------- */
  var listBox = document.getElementById('allPosts');
  if (listBox) {
    var filterBar = document.getElementById('tagFilter');
    var allRows = [];

    function paint(rows) {
      listBox.innerHTML = rows.length ? rows.map(cardHtml).join('') : emptyHtml('这个分类下还没有文章。');
    }

    listBox.innerHTML = skeleton(3);
    YQ.listPublished({ limit: 100 })
      .then(function (res) {
        if (res.error) throw res.error;
        allRows = res.data || [];

        // 标签筛选
        if (filterBar) {
          var tags = ['全部'];
          allRows.forEach(function (a) {
            if (a.tag && tags.indexOf(a.tag) === -1) tags.push(a.tag);
          });
          filterBar.innerHTML = tags.map(function (t, i) {
            return '<button type="button" class="pick-btn' + (i === 0 ? ' is-on' : '') +
              '" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
          }).join('');
          filterBar.addEventListener('click', function (e) {
            var btn = e.target.closest('.pick-btn');
            if (!btn) return;
            Array.prototype.forEach.call(filterBar.querySelectorAll('.pick-btn'), function (b) {
              b.classList.toggle('is-on', b === btn);
            });
            var tag = btn.getAttribute('data-tag');
            paint(tag === '全部' ? allRows : allRows.filter(function (a) { return a.tag === tag; }));
          });
        }

        paint(allRows);
      })
      .catch(function () {
        listBox.innerHTML = emptyHtml('文章暂时加载不出来，请稍后再试。');
      });
  }

  /* ---------------- 文章详情页 ---------------- */
  var viewBox = document.getElementById('articleView');
  if (viewBox) {
    var id = new URLSearchParams(window.location.search).get('id');
    if (!id) {
      viewBox.innerHTML = '<div class="article-state"><h1>没有找到这篇文章</h1><p>链接可能不完整，回文章列表看看。</p><a class="btn btn-primary" href="articles.html">返回文章列表</a></div>';
    } else {
      viewBox.innerHTML = '<div class="article-state"><p class="loading-text">正在加载…</p></div>';
      YQ.getArticle(id)
        .then(function (res) {
          if (res.error) throw res.error;
          var a = res.data;
          if (!a) {
            viewBox.innerHTML = '<div class="article-state"><h1>这篇文章不存在或已下架</h1><a class="btn btn-primary" href="articles.html">返回文章列表</a></div>';
            return;
          }
          document.title = a.title + '｜烟台爻启网络科技';
          var descEl = document.querySelector('meta[name="description"]');
          if (descEl && a.summary) descEl.setAttribute('content', a.summary);

          viewBox.innerHTML =
            '<article class="article">' +
              '<a class="back-link" href="articles.html">← 全部文章</a>' +
              '<div class="article-head">' +
                '<span class="pc-tag inline">' + esc(a.tag || '行业观察') + '</span>' +
                '<h1>' + esc(a.title) + '</h1>' +
                '<p class="article-meta">' + esc(fmtDate(a.created_at)) + '　·　' + esc(a.author || '爻启网络科技') + '</p>' +
              '</div>' +
              '<div class="article-body">' + mdToHtml(a.content) + '</div>' +
              '<div class="article-cta">' +
                '<div><strong>想做一个小程序？</strong><p>微信 / 电话 15605350855，聊十分钟就知道要多少钱。</p></div>' +
                '<a class="btn btn-primary" href="tel:15605350855">打电话咨询</a>' +
              '</div>' +
            '</article>';
        })
        .catch(function () {
          viewBox.innerHTML = '<div class="article-state"><h1>文章加载失败</h1><p>网络或服务暂时不可用，请稍后刷新。</p><a class="btn btn-primary" href="articles.html">返回文章列表</a></div>';
        });
    }
  }

  // 供后台预览使用
  window.YQ_MD = mdToHtml;
})();
