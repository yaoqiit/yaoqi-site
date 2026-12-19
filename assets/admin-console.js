/* ===========================================================
   爻启官网后台 · 前端逻辑
   三个模块：留言、排版、文章。全部走 /api，无第三方依赖。
   =========================================================== */
(function () {
  'use strict';

  var state = {
    user: null,
    tab: 'dash',
    leads: [],
    articles: [],
    editing: null,
    content: {},
    blocks: [],
    schema: null,
    dirty: false
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg, isErr) {
    var el = $('#toast');
    el.textContent = msg;
    el.className = 'toast on' + (isErr ? ' err' : '');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  function api(method, path, body) {
    var opt = { method: method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    return fetch(path, opt).then(function (r) {
      return r.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = { message: txt }; }
        if (!r.ok) {
          var err = new Error((data && (data.message || data.error)) || ('请求失败 ' + r.status));
          err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }

  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ---------------- 登录 ---------------- */
  function showApp() {
    $('#login').style.display = 'none';
    $('#app').classList.add('on');
    $('#who').textContent = state.user ? state.user.username : '';
    go('dash');
  }

  function bindLogin() {
    $('#loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('#loginBtn');
      btn.disabled = true;
      btn.textContent = '登录中…';
      api('POST', '/api/auth/login', {
        username: $('#u').value.trim(),
        password: $('#p').value
      })
        .then(function (res) {
          state.user = res.user;
          showApp();
        })
        .catch(function (err) {
          $('#loginHint').textContent = err.message || '登录失败';
        })
        .then(function () {
          btn.disabled = false;
          btn.textContent = '登录';
        });
    });
  }

  /* ---------------- 导航 ---------------- */
  function go(tab) {
    state.tab = tab;
    $$('.side button[data-tab]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === tab);
    });
    var titles = { dash: '概览', leads: '客户留言', layout: '网页排版', articles: '文章管理' };
    $('#title').textContent = titles[tab] || '';
    $$('#panels > section').forEach(function (s) {
      s.style.display = s.getAttribute('data-panel') === tab ? '' : 'none';
    });
    if (tab === 'dash') loadStats();
    if (tab === 'leads') loadLeads();
    if (tab === 'layout') loadLayout();
    if (tab === 'articles') loadArticles();
  }

  /* ---------------- 概览 ---------------- */
  function loadStats() {
    api('GET', '/api/admin/stats').then(function (s) {
      $('#s-articles').textContent = s.articles;
      $('#s-drafts').textContent = s.drafts;
      $('#s-leads').textContent = s.leads;
      $('#s-unhandled').textContent = s.unhandled;
      $('#s-store').textContent = s.store === 'cloudbase' ? '云开发数据库' : '本地 SQLite';
      var badge = $('#leadBadge');
      if (s.unhandled > 0) {
        badge.textContent = s.unhandled > 99 ? '99+' : s.unhandled;
        badge.style.display = '';
      } else {
        badge.style.display = 'none';
      }
    }).catch(function (e) {
      if (e.status === 401) return logout(true);
      toast(e.message, true);
    });
  }

  /* ---------------- 留言 ---------------- */
  function loadLeads() {
    $('#leadList').innerHTML = '<div class="empty">加载中…</div>';
    api('GET', '/api/admin/leads').then(function (res) {
      state.leads = res.items || [];
      renderLeads();
    }).catch(function (e) {
      if (e.status === 401) return logout(true);
      $('#leadList').innerHTML = '<div class="empty">' + esc(e.message) + '</div>';
    });
  }

  function renderLeads() {
    var kw = ($('#leadSearch').value || '').trim().toLowerCase();
    var rows = state.leads.filter(function (l) {
      if (!kw) return true;
      return [l.name, l.phone, l.wechat, l.need_type, l.message, l.source]
        .join(' ').toLowerCase().indexOf(kw) >= 0;
    });

    if (!rows.length) {
      $('#leadList').innerHTML = '<div class="empty">' + (state.leads.length ? '没有匹配的留言' : '还没有收到留言') + '</div>';
      return;
    }

    var html = ['<table class="tbl"><thead><tr>',
      '<th style="width:110px">称呼</th>',
      '<th style="width:150px">联系方式</th>',
      '<th style="width:110px">想做</th>',
      '<th>需求描述</th>',
      '<th style="width:120px">时间</th>',
      '<th style="width:80px">状态</th>',
      '<th style="width:190px">操作</th>',
      '</tr></thead><tbody>'];

    rows.forEach(function (l) {
      var handled = Number(l.handled) === 1;
      html.push('<tr data-id="' + esc(l.id) + '">');
      html.push('<td class="name">' + esc(l.name || '未留称呼') + '</td>');
      html.push('<td>' + esc(l.phone || l.wechat || '-') + '</td>');
      html.push('<td>' + esc(l.need_type || '-') + '</td>');
      html.push('<td class="msg">' + esc(l.message || '-') + '</td>');
      html.push('<td class="time">' + esc(fmtTime(l.created_at)) + '</td>');
      html.push('<td><span class="pill ' + (handled ? 'done' : 'new') + '">' + (handled ? '已跟进' : '待跟进') + '</span></td>');
      html.push('<td><div class="acts">');
      html.push('<button class="btn btn-ghost btn-sm" data-act="handled" data-v="' + (handled ? '0' : '1') + '">' + (handled ? '取消跟进' : '标记跟进') + '</button>');
      html.push('<button class="btn btn-ghost btn-sm" data-act="copy">复制</button>');
      html.push('<button class="btn btn-danger btn-sm" data-act="del">删除</button>');
      html.push('</div></td>');
      html.push('</tr>');
    });
    html.push('</tbody></table>');
    $('#leadList').innerHTML = html.join('');
  }

  function leadCopy(l) {
    var lines = [
      '称呼：' + (l.name || ''),
      '联系方式：' + (l.phone || ''),
      '想做：' + (l.need_type || ''),
      '需求：' + (l.message || ''),
      '时间：' + fmtTime(l.created_at)
    ];
    copyText(lines.join('\n')).then(function () { toast('已复制这条留言'); })
      .catch(function () { toast('复制失败，请手动选中', true); });
  }

  function copyAllLeads() {
    if (!state.leads.length) return toast('暂无留言', true);
    var rows = ['称呼\t联系方式\t想做\t需求\t时间\t状态'];
    state.leads.forEach(function (l) {
      rows.push([l.name || '', l.phone || '', l.need_type || '', (l.message || '').replace(/\s+/g, ' '), fmtTime(l.created_at), Number(l.handled) === 1 ? '已跟进' : '待跟进'].join('\t'));
    });
    copyText(rows.join('\n')).then(function () { toast('已复制 ' + state.leads.length + ' 条，可直接粘贴到 Excel'); })
      .catch(function () { toast('复制失败', true); });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      ok ? resolve() : reject(new Error('copy failed'));
    });
  }

  /* ---------------- 排版 ---------------- */
  function loadLayout() {
    $('#layoutPane').innerHTML = '<div class="empty">加载中…</div>';
    Promise.all([api('GET', '/api/admin/schema'), api('GET', '/api/admin/content')])
      .then(function (res) {
        state.schema = res[0];
        state.content = res[1].content || {};
        state.blocks = (res[1].blocks || []).slice();
        state.dirty = false;
        renderBlocks();
        renderFields();
        updateSaveBar();
      })
      .catch(function (e) {
        if (e.status === 401) return logout(true);
        $('#layoutPane').innerHTML = '<div class="empty">' + esc(e.message) + '</div>';
      });
  }

  function renderBlocks() {
    var box = $('#blockList');
    box.innerHTML = '';
    state.blocks.forEach(function (b, i) {
      var el = document.createElement('div');
      el.className = 'block-item' + (b.visible ? '' : ' off');
      el.innerHTML = '<b>' + esc(b.label || b.key) + '</b>' +
        '<div class="moves">' +
        '<button class="icon-btn" data-mv="-1" title="上移"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="icon-btn" data-mv="1" title="下移"' + (i === state.blocks.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button class="icon-btn" data-vis="1" title="显示/隐藏">' + (b.visible ? '👁' : '🚫') + '</button>' +
        '</div>';
      el.setAttribute('data-key', b.key);
      box.appendChild(el);
    });
  }

  function moveBlock(key, dir) {
    var i = state.blocks.findIndex(function (b) { return b.key === key; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= state.blocks.length) return;
    var tmp = state.blocks[i];
    state.blocks[i] = state.blocks[j];
    state.blocks[j] = tmp;
    state.blocks.forEach(function (b, n) { b.sort = n; });
    state.dirty = true;
    renderBlocks();
    updateSaveBar();
  }

  function toggleBlock(key) {
    var b = state.blocks.find(function (x) { return x.key === key; });
    if (!b) return;
    b.visible = !b.visible;
    state.dirty = true;
    renderBlocks();
    updateSaveBar();
  }

  function renderFields() {
    var groups = {};
    state.schema.fields.forEach(function (fd) {
      var block = fd.group || fd.key.split('.')[0];
      (groups[block] = groups[block] || []).push(fd);
    });

    var html = [];
    state.schema.blocks.forEach(function (b) {
      var list = groups[b.key] || [];
      if (!list.length) return;
      html.push('<div class="card" data-group="' + esc(b.key) + '">');
      html.push('<div class="card-h"><h3>' + esc(b.label) + '</h3><span class="hint">' + list.length + ' 项可改</span>');
      html.push('<div class="right"><button class="btn btn-ghost btn-sm" data-jump="' + esc(b.key) + '">在页面中定位</button></div></div>');
      html.push('<div class="card-b">');
      list.forEach(function (fd) {
        var val = state.content[fd.key];
        var cur = (val === undefined || val === '') ? fd.def : val;
        html.push('<div class="field" data-field="' + esc(fd.key) + '">');
        html.push('<label>' + esc(fd.label) + '<em>' + esc(fd.key) + '</em></label>');

        if (fd.type === 'image') {
          html.push('<div class="img-row">');
          html.push('<img src="' + esc(cur || '') + '" alt="预览" data-img-prev>');
          html.push('<div class="col">');
          html.push('<input type="text" value="' + esc(cur || '') + '" data-input readonly>');
          html.push('<div style="display:flex;gap:8px;margin-top:8px;align-items:center">');
          var kbLimit = Math.round((((state.schema && state.schema.limits && state.schema.limits.upload) || 716800)) / 1024);
          html.push('<label class="btn btn-ghost btn-sm" style="cursor:pointer">选择图片<input type="file" accept="image/*" hidden data-img-file></label>');
          html.push('<span class="hint" data-img-state>建议宽 1080px 以内，小于 ' + kbLimit + 'KB</span>');
          html.push('</div></div></div>');
        } else if (fd.type === 'html') {
          html.push('<textarea rows="3" data-input>' + esc(cur || '') + '</textarea>');
          html.push('<p class="hint">' + esc(fd.hint || '可写 HTML 标签') + '</p>');
        } else {
          var longText = String(cur || '').length > 40;
          if (longText) {
            html.push('<textarea rows="2" data-input>' + esc(cur || '') + '</textarea>');
          } else {
            html.push('<input type="text" value="' + esc(cur || '') + '" data-input>');
          }
          if (fd.hint) html.push('<p class="hint">' + esc(fd.hint) + '</p>');
        }
        html.push('</div>');
      });
      html.push('</div></div>');
    });
    $('#layoutPane').innerHTML = html.join('');
  }

  function updateSaveBar() {
    var bar = $('#saveState');
    if (!bar) return;
    bar.textContent = state.dirty ? '有未保存的改动' : '已是最新';
    $('#saveBtn').disabled = !state.dirty;
  }

  function collectLayout() {
    var content = {};
    $$('#layoutPane .field').forEach(function (f) {
      var key = f.getAttribute('data-field');
      var input = $('[data-input]', f);
      if (input) content[key] = input.value;
    });
    return {
      content: content,
      blocks: state.blocks.map(function (b, i) {
        return { key: b.key, label: b.label, visible: !!b.visible, sort: i };
      })
    };
  }

  function saveLayout() {
    var payload = collectLayout();
    var btn = $('#saveBtn');
    btn.disabled = true;
    btn.textContent = '保存中…';
    api('PUT', '/api/admin/content', payload)
      .then(function (res) {
        state.content = res.content || {};
        state.blocks = (res.blocks || []).slice();
        state.dirty = false;
        toast('已保存，刷新前台页面即可看到');
        renderBlocks();
        updateSaveBar();
      })
      .catch(function (e) {
        if (e.status === 401) return logout(true);
        toast(e.message, true);
      })
      .then(function () {
        btn.textContent = '保存并发布';
        btn.disabled = !state.dirty;
      });
  }

  function uploadImage(file, wrap) {
    if (!file) return;
    var limit = (state.schema && state.schema.limits && state.schema.limits.upload) || 700 * 1024;
    if (file.size > limit) {
      return toast('图片 ' + Math.round(file.size / 1024) + 'KB，超过上限 ' + Math.round(limit / 1024) + 'KB，请先压缩', true);
    }
    var stateEl = $('[data-img-state]', wrap);
    if (stateEl) stateEl.textContent = '上传中…';

    var reader = new FileReader();
    reader.onload = function () {
      var dataUrl = String(reader.result || '');
      api('POST', '/api/admin/media', {
        mime: file.type,
        filename: file.name,
        data: dataUrl
      })
        .then(function (res) {
          var url = res.item.url;
          $('[data-input]', wrap).value = url;
          $('[data-img-prev]', wrap).setAttribute('src', url);
          if (stateEl) stateEl.textContent = '已上传（' + Math.round(res.item.size / 1024) + ' KB）';
          state.dirty = true;
          updateSaveBar();
          toast('图片已上传，记得点保存');
        })
        .catch(function (e) {
          if (stateEl) stateEl.textContent = '上传失败';
          toast(e.message, true);
        });
    };
    reader.readAsDataURL(file);
  }

  /* ---------------- 文章 ---------------- */
  function loadArticles() {
    $('#artList').innerHTML = '<div class="empty">加载中…</div>';
    api('GET', '/api/admin/articles').then(function (res) {
      state.articles = res.items || [];
      renderArticles();
      if (!state.editing) openArticle(null);
    }).catch(function (e) {
      if (e.status === 401) return logout(true);
      $('#artList').innerHTML = '<div class="empty">' + esc(e.message) + '</div>';
    });
  }

  function renderArticles() {
    if (!state.articles.length) {
      $('#artList').innerHTML = '<div class="empty">还没有文章，点右上角「写新文章」</div>';
      return;
    }
    var html = state.articles.map(function (a) {
      var on = state.editing && state.editing.id === a.id;
      return '<div class="art-row' + (on ? ' on' : '') + '" data-id="' + esc(a.id) + '">' +
        '<div class="t"><b>' + esc(a.title) + '</b><small>' + esc(fmtTime(a.created_at)) + ' · ' + esc(a.tag || '') + '</small></div>' +
        '<span class="pill ' + (a.status === 'draft' ? 'draft' : 'live') + '">' + (a.status === 'draft' ? '草稿' : '已发布') + '</span>' +
        '</div>';
    }).join('');
    $('#artList').innerHTML = html;
  }

  function openArticle(id) {
    if (!id) {
      state.editing = { id: null, title: '', tag: '行业观察', summary: '', content: '', status: 'published' };
    } else {
      var brief = state.articles.find(function (a) { return a.id === id; });
      if (!brief) return;
      state.editing = { id: id, title: brief.title, tag: brief.tag, summary: brief.summary, content: '', status: brief.status };
    }
    fillEditor();

    if (id) {
      api('GET', '/api/admin/articles/' + encodeURIComponent(id)).then(function (res) {
        state.editing = res.item;
        fillEditor();
      }).catch(function (e) { toast(e.message, true); });
    }
  }

  function fillEditor() {
    var a = state.editing || {};
    $('#aTitle').value = a.title || '';
    $('#aTag').value = a.tag || '行业观察';
    $('#aStatus').value = a.status || 'published';
    $('#aSummary').value = a.summary || '';
    $('#aContent').value = a.content || '';
    $('#artHint').textContent = a.id ? ('编辑中 · ' + fmtTime(a.created_at)) : '新建文章';
    $('#delArt').style.display = a.id ? '' : 'none';
    renderPreview();
    renderArticles();
  }

  /* 极简 Markdown 渲染，够预览用 */
  function md(src) {
    var lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
    var out = [];
    var inList = null;

    function inline(s) {
      return esc(s)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    }

    function closeList() {
      if (inList) { out.push('</' + inList + '>'); inList = null; }
    }

    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) { closeList(); return; }

      var m;
      if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
        closeList();
        var lv = Math.min(m[1].length, 4);
        out.push('<h' + lv + '>' + inline(m[2]) + '</h' + lv + '>');
        return;
      }
      if (/^>\s?/.test(line)) {
        closeList();
        out.push('<blockquote>' + inline(line.replace(/^>\s?/, '')) + '</blockquote>');
        return;
      }
      if ((m = line.match(/^[-*+]\s+(.*)$/))) {
        if (inList !== 'ul') { closeList(); out.push('<ul>'); inList = 'ul'; }
        out.push('<li>' + inline(m[1]) + '</li>');
        return;
      }
      if ((m = line.match(/^\d+[.)]\s+(.*)$/))) {
        if (inList !== 'ol') { closeList(); out.push('<ol>'); inList = 'ol'; }
        out.push('<li>' + inline(m[1]) + '</li>');
        return;
      }
      closeList();
      out.push('<p>' + inline(line) + '</p>');
    });
    closeList();
    return out.join('\n');
  }

  function renderPreview() {
    var v = $('#aContent').value;
    $('#aPreview').innerHTML = v.trim() ? md(v) : '<p style="color:#7a9186">（正文为空，左侧输入后这里实时预览）</p>';
  }

  function saveArticle() {
    var a = state.editing || {};
    var body = {
      title: $('#aTitle').value.trim(),
      tag: $('#aTag').value,
      summary: $('#aSummary').value.trim(),
      content: $('#aContent').value,
      status: $('#aStatus').value
    };
    if (!body.title) return toast('请填标题', true);
    if (!body.content.trim()) return toast('请填正文', true);

    var btn = $('#saveArt');
    btn.disabled = true;
    var req = a.id
      ? api('PUT', '/api/admin/articles/' + encodeURIComponent(a.id), body)
      : api('POST', '/api/admin/articles', body);

    req.then(function (res) {
      state.editing = res.item;
      toast(a.id ? '已更新' : '已发布');
      fillEditor();
      return loadArticles();
    }).catch(function (e) {
      if (e.status === 401) return logout(true);
      toast(e.message, true);
    }).then(function () { btn.disabled = false; });
  }

  function deleteArticle() {
    var a = state.editing || {};
    if (!a.id) return;
    if (!confirm('确定删除《' + a.title + '》？删除后不可恢复。')) return;
    api('DELETE', '/api/admin/articles/' + encodeURIComponent(a.id))
      .then(function () {
        toast('已删除');
        state.editing = null;
        return loadArticles();
      })
      .catch(function (e) { toast(e.message, true); });
  }

  /* ---------------- 退出 ---------------- */
  function logout(silent) {
    api('POST', '/api/auth/logout').catch(function () { }).then(function () {
      state.user = null;
      $('#app').classList.remove('on');
      $('#login').style.display = '';
      $('#p').value = '';
      if (!silent) $('#loginHint').textContent = '';
    });
  }

  /* ---------------- 事件绑定 ---------------- */
  function bind() {
    $$('.side button[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-tab')); });
    });

    $('#logout').addEventListener('click', function () { logout(false); });

    /* 留言 */
    $('#leadSearch').addEventListener('input', renderLeads);
    $('#copyAll').addEventListener('click', copyAllLeads);
    $('#refreshLeads').addEventListener('click', loadLeads);
    $('#leadList').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]');
      if (!btn) return;
      var tr = btn.closest('tr');
      var id = tr.getAttribute('data-id');
      var lead = state.leads.find(function (l) { return l.id === id; });
      if (!lead) return;
      var act = btn.getAttribute('data-act');

      if (act === 'copy') return leadCopy(lead);
      if (act === 'del') {
        if (!confirm('删除这条留言？')) return;
        api('DELETE', '/api/admin/leads/' + encodeURIComponent(id))
          .then(function () { toast('已删除'); loadLeads(); loadStats(); })
          .catch(function (err) { toast(err.message, true); });
        return;
      }
      if (act === 'handled') {
        var v = btn.getAttribute('data-v') === '1';
        api('PUT', '/api/admin/leads/' + encodeURIComponent(id), { handled: v })
          .then(function () { loadLeads(); loadStats(); })
          .catch(function (err) { toast(err.message, true); });
      }
    });

    /* 排版 */
    $('#blockList').addEventListener('click', function (e) {
      var item = e.target.closest('.block-item');
      if (!item) return;
      var key = item.getAttribute('data-key');
      var mv = e.target.getAttribute('data-mv');
      if (mv) return moveBlock(key, Number(mv));
      if (e.target.hasAttribute('data-vis')) return toggleBlock(key);
    });

    $('#layoutPane').addEventListener('input', function (e) {
      if (!e.target.hasAttribute('data-input')) return;
      if (e.target.tagName === 'INPUT' && e.target.hasAttribute('readonly')) return;
      state.dirty = true;
      updateSaveBar();
      e.target.closest('.field').classList.add('saved');
    });

    $('#layoutPane').addEventListener('change', function (e) {
      if (e.target.hasAttribute('data-img-file')) {
        var wrap = e.target.closest('.field');
        uploadImage(e.target.files[0], wrap);
      }
    });

    $('#layoutPane').addEventListener('click', function (e) {
      var jump = e.target.getAttribute('data-jump');
      if (jump) {
        var g = $('#layoutPane [data-group="' + jump + '"]');
        if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    $('#saveBtn').addEventListener('click', saveLayout);

    $('#layoutPane').addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        if (state.dirty) saveLayout();
      }
    });

    /* 文章 */
    $('#newArt').addEventListener('click', function () { openArticle(null); });
    $('#saveArt').addEventListener('click', saveArticle);
    $('#delArt').addEventListener('click', deleteArticle);
    $('#aContent').addEventListener('input', renderPreview);
    $('#aTitle').addEventListener('input', function () {
      if (!state.editing) return;
      state.editing.title = $('#aTitle').value;
    });

    $('#artList').addEventListener('click', function (e) {
      var row = e.target.closest('.art-row');
      if (row) openArticle(row.getAttribute('data-id'));
    });

    window.addEventListener('beforeunload', function (e) {
      if (state.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  /* ---------------- 启动 ---------------- */
  bindLogin();
  bind();
  api('GET', '/api/auth/me').then(function (res) {
    if (res && res.user) {
      state.user = res.user;
      showApp();
    }
  }).catch(function () { });
})();
