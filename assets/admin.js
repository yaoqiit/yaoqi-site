/* ===========================================================
   后台：登录、文章管理、客户留资
   =========================================================== */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var loginView = $('loginView');
  var appView = $('appView');
  var loginForm = $('loginForm');
  var loginEmail = $('loginEmail');
  var loginCode = $('loginCode');
  var loginMsg = $('loginMsg');
  var codeRow = $('codeRow');
  var codeSentTo = $('codeSentTo');
  var btnLogin = $('btnLogin');
  var btnResend = $('btnResend');
  var btnSignOut = $('btnSignOut');
  var whoami = $('whoami');

  var session = null;
  var pendingOtp = null;
  var stage = 'send';      // send | verify
  var resendTimer = null;
  var allPosts = [];
  var allLeads = [];
  var editingId = null;

  /* ---------------- 基础工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var toastEl = $('toast');
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2800);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;top:-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      ok ? resolve() : reject(new Error('copy failed'));
    });
  }

  function fmtTime(v) {
    if (!v) return '';
    var d = new Date(v);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function errText(err, fallback) {
    if (!err) return fallback;
    if (typeof err === 'string') return humanize(err) || err;
    if (err.message) return humanize(err.message) || err.message;
    if (err.error_description) return err.error_description;
    if (err.code) return fallback + '（' + err.code + '）';
    return fallback;
  }

  /* 把服务端的英文报错翻成人话 */
  function humanize(msg) {
    var m = String(msg || '');
    if (/up to 1 (text )?message per minute|rate limit|too many/i.test(m)) {
      return '发送太频繁，请等 1 分钟后再点「发送验证码」。';
    }
    if (/expired/i.test(m)) return '验证码已过期，请重新获取。';
    if (/invalid|incorrect/i.test(m)) return '验证码不正确，请检查后重试。';
    return '';
  }

  /* HTTP 访问时给一行提示（不阻断登录） */
  function markInsecure() {
    if (window.isSecureContext) return;
    var card = document.querySelector('.login-card');
    if (!card || card.querySelector('.http-note')) return;
    var note = document.createElement('p');
    note.className = 'http-note';
    note.textContent = '当前通过 HTTP（IP 地址）访问，登录可正常使用；但微信内打开这种链接会被拦截，对外建议改用 HTTPS 域名。';
    var sub = card.querySelector('.login-sub');
    if (sub && sub.nextSibling) card.insertBefore(note, sub.nextSibling);
    else card.appendChild(note);
  }

  function setMsg(text, state) {
    loginMsg.textContent = text || '';
    loginMsg.className = 'login-msg' + (state ? ' ' + state : '');
  }

  /* ---------------- 启动 ---------------- */
  async function boot() {
    try {
      var res = await YQ.getSession();
      if (res && res.data) {
        await enterApp(res.data);
        return;
      }
    } catch (e) {
      console.warn('[admin] 会话恢复失败', e && e.message);
    }
    showLogin();
  }

  /* 视图切换：同时操作 hidden 与内联 display，
     避免样式表里的 display 规则盖掉 hidden 导致“登录后不跳转” */
  function show(el) {
    if (!el) return;
    el.hidden = false;
    el.style.display = '';
  }
  function hide(el) {
    if (!el) return;
    el.hidden = true;
    el.style.display = 'none';
  }

  function showLogin() {
    show(loginView);
    hide(appView);
    hide(btnSignOut);
    whoami.textContent = '';
    markInsecure();
    window.scrollTo(0, 0);
  }

  async function enterApp(s) {
    session = s;
    var user = (s && s.user) || {};
    var uid = String(user.id || user.uid || user.email || '');
    var label = user.email || user.name || ('账号 ' + uid.slice(-6));

    // 管理员校验：首次登录的账号认领管理员
    var gate;
    try {
      var got = await YQ.getSetting('admin_uid');
      if (got.error) throw got.error;
      var row = got.data;
      if (!row || !row.value) {
        var set = await YQ.setSetting('admin_uid', uid);
        if (set.error) throw set.error;
        gate = { ok: true };
        toast('已把这个账号设为管理员');
      } else if (String(row.value) === uid) {
        gate = { ok: true };
      } else {
        gate = { ok: false, adminUid: String(row.value) };
      }
    } catch (e) {
      // 校验链路异常时不锁死后台，避免管理员自己进不去
      console.warn('[admin] 管理员校验异常', e && e.message);
      gate = { ok: true, degraded: true };
    }

    if (!gate.ok) {
      showDenied(label);
      return;
    }

    hide(loginView);
    show(appView);
    show(btnSignOut);
    whoami.textContent = label;
    whoami.title = label;
    window.scrollTo(0, 0);
    loadPosts();
    loadLeads();
  }

  function showDenied(label) {
    hide(loginView);
    hide(appView);
    if (document.getElementById('deniedView')) return;
    var sec = document.createElement('section');
    sec.className = 'login-wrap';
    sec.id = 'deniedView';
    sec.innerHTML =
      '<div class="login-card">' +
        '<span class="brand-mark lg" aria-hidden="true">!</span>' +
        '<h1>没有后台权限</h1>' +
        '<p class="login-sub">当前账号 <strong>' + esc(label) + '</strong> 不是本站管理员。<br>请退出后，用管理员邮箱登录。</p>' +
        '<button class="btn btn-primary btn-block btn-lg" type="button" id="btnDeniedOut">退出当前账号</button>' +
      '</div>';
    document.body.appendChild(sec);
    var out = document.getElementById('btnDeniedOut');
    out.addEventListener('click', async function () {
      out.disabled = true;
      try { await YQ.signOut(); } catch (e) { /* 忽略 */ }
      location.reload();
    });
  }

  /* ---------------- 登录 ---------------- */
  function startCountdown(seconds) {
    var left = seconds;
    btnResend.disabled = true;
    btnResend.textContent = left + 's 后可重发';
    clearInterval(resendTimer);
    resendTimer = setInterval(function () {
      left -= 1;
      if (left <= 0) {
        clearInterval(resendTimer);
        btnResend.disabled = false;
        btnResend.textContent = '重新发送';
        return;
      }
      btnResend.textContent = left + 's 后可重发';
    }, 1000);
  }

  function toVerifyStage(email) {
    stage = 'verify';
    show(codeRow);
    codeSentTo.textContent = email;
    btnLogin.textContent = '登录';
    loginCode.focus();
    startCountdown(60);
  }

  async function sendCode(email) {
    btnLogin.disabled = true;
    setMsg('正在发送验证码…');
    try {
      var sent = await YQ.sendLoginCode(email);
      if (sent.error) {
        setMsg(errText(sent.error, '验证码发送失败'), 'bad');
        btnLogin.disabled = false;
        return;
      }
      pendingOtp = {
        email: email,
        verificationId: sent.data.verificationId,
        isExistingUser: sent.data.isExistingUser
      };
      setMsg('验证码已发送到 ' + email + '，去看看邮箱（含垃圾箱）', 'ok');
      toVerifyStage(email);
    } catch (e) {
      setMsg(errText(e, '验证码发送失败，请检查网络'), 'bad');
    }
    btnLogin.disabled = false;
    btnLogin.textContent = '登录';
  }

  async function doVerify(token) {
    if (!pendingOtp) {
      setMsg('请先获取验证码', 'bad');
      stage = 'send';
      btnLogin.textContent = '发送验证码';
      return;
    }
    btnLogin.disabled = true;
    setMsg('正在验证…');
    try {
      var done = await YQ.verifyLoginCode(pendingOtp, token);
      if (done.error) {
        setMsg(errText(done.error, '验证码不正确或已过期'), 'bad');
        btnLogin.disabled = false;
        return;
      }
      pendingOtp = null;
      setMsg('验证通过，正在进入后台…', 'ok');

      var sess = (done && done.data) || null;
      if (!sess) {
        try {
          var again = await YQ.getSession();
          sess = (again && again.data) || null;
        } catch (e0) { /* 忽略 */ }
      }
      await enterApp(sess);
    } catch (e) {
      // 校验成功但进入后台时出错：先确认会话是否已建立，避免误报登录失败
      try {
        var got = await YQ.getSession();
        if (got && got.data) { btnLogin.disabled = false; await enterApp(got.data); return; }
      } catch (e2) { /* 忽略 */ }
      setMsg(errText(e, '登录失败，请重试'), 'bad');
      btnLogin.disabled = false;
    }
  }

  if (loginForm) {
    loginForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (stage === 'send') {
        var email = (loginEmail.value || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
          setMsg('请填写正确的邮箱地址', 'bad');
          loginEmail.focus();
          return;
        }
        sendCode(email);
      } else {
        var token = (loginCode.value || '').trim();
        if (!token) {
          setMsg('请输入邮箱里收到的验证码', 'bad');
          loginCode.focus();
          return;
        }
        doVerify(token);
      }
    });
  }

  if (btnResend) {
    btnResend.addEventListener('click', function () {
      var email = (pendingOtp && pendingOtp.email) || (loginEmail.value || '').trim();
      if (!email) return;
      sendCode(email);
    });
  }

  if (loginEmail) {
    loginEmail.addEventListener('input', function () {
      if (stage === 'verify' && pendingOtp && loginEmail.value.trim() !== pendingOtp.email) {
        stage = 'send';
        pendingOtp = null;
        hide(codeRow);
        btnLogin.textContent = '发送验证码';
        clearInterval(resendTimer);
        btnResend.disabled = true;
        setMsg('');
      }
    });
  }

  if (btnSignOut) {
    btnSignOut.addEventListener('click', async function () {
      btnSignOut.disabled = true;
      try { await YQ.signOut(); } catch (e) { /* 忽略 */ }
      location.reload();
    });
  }

  /* ---------------- Tab ---------------- */
  var tabs = document.querySelectorAll('.adm-tab');
  Array.prototype.forEach.call(tabs, function (tab) {
    tab.addEventListener('click', function () {
      var name = tab.getAttribute('data-tab');
      Array.prototype.forEach.call(tabs, function (t) {
        var on = t === tab;
        t.classList.toggle('is-on', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $('panelPosts').hidden = name !== 'posts';
      $('panelLeads').hidden = name !== 'leads';
      if (name === 'posts') { show($('panelPosts')); hide($('panelLeads')); }
      else { show($('panelLeads')); hide($('panelPosts')); }
      $('btnNew').style.display = name === 'posts' ? '' : 'none';
    });
  });

  /* ---------------- 文章列表 ---------------- */
  var postList = $('postList');
  var postCount = $('postCount');

  function postRow(a) {
    var published = a.status === 'published';
    var title = published
      ? '<a class="ar-title" href="article.html?id=' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener">' + esc(a.title) + '</a>'
      : '<span class="ar-title">' + esc(a.title) + '</span>';
    return '<div class="adm-row">' +
      '<div class="ar-body">' +
        title +
        '<div class="ar-meta">' +
          '<span class="pill-state ' + (published ? 'on' : 'off') + '">' + (published ? '已发布' : '草稿') + '</span>' +
          '<span>' + esc(a.tag || '未分类') + '</span>' +
          '<span>' + esc(fmtTime(a.created_at)) + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="ar-actions">' +
        '<button class="btn btn-outline" type="button" data-act="edit" data-id="' + a.id + '">编辑</button>' +
        '<button class="btn btn-ghost" type="button" data-act="toggle" data-id="' + a.id + '">' + (published ? '转为草稿' : '发布') + '</button>' +
        '<button class="btn btn-ghost" type="button" data-act="del" data-id="' + a.id + '">删除</button>' +
      '</div>' +
    '</div>';
  }

  async function loadPosts() {
    postList.innerHTML = '<div class="ar-empty">正在加载…</div>';
    postCount.textContent = '加载中…';
    try {
      var res = await YQ.listAllArticles();
      if (res.error) throw res.error;
      allPosts = res.data || [];
      postCount.textContent = '共 ' + allPosts.length + ' 篇（已发布 ' +
        allPosts.filter(function (a) { return a.status === 'published'; }).length + ' 篇）';
      postList.innerHTML = allPosts.length
        ? allPosts.map(postRow).join('')
        : '<div class="ar-empty">还没有文章，点右上角「写新文章」开始。</div>';
    } catch (e) {
      postCount.textContent = '';
      postList.innerHTML = '<div class="ar-empty">文章加载失败：' + esc(errText(e, '请刷新重试')) + '</div>';
    }
  }

  if ($('btnReloadPosts')) $('btnReloadPosts').addEventListener('click', loadPosts);

  postList.addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-act]');
    if (!btn) return;
    var id = btn.getAttribute('data-id');
    var act = btn.getAttribute('data-act');
    var row = allPosts.filter(function (a) { return String(a.id) === String(id); })[0];
    if (!row) return;

    if (act === 'edit') {
      openEditor(row);
      return;
    }

    if (act === 'toggle') {
      var next = row.status === 'published' ? 'draft' : 'published';
      btn.disabled = true;
      try {
        var up = await YQ.updateArticle(id, { status: next, updated_at: new Date().toISOString() });
        if (up.error) throw up.error;
        if (!up.data || !up.data.length) throw new Error('没有权限修改这篇（可能不是你的文章）');
        toast(next === 'published' ? '已发布' : '已转为草稿');
        loadPosts();
      } catch (err) {
        btn.disabled = false;
        toast(errText(err, '操作失败'));
      }
      return;
    }

    if (act === 'del') {
      if (!window.confirm('删除《' + row.title + '》？删除后不可恢复。')) return;
      btn.disabled = true;
      try {
        var del = await YQ.deleteArticle(id);
        if (del.error) throw del.error;
        if (!del.data || !del.data.length) throw new Error('没有权限删除这篇');
        toast('已删除');
        if (String(editingId) === String(id)) closeEditor();
        loadPosts();
      } catch (err) {
        btn.disabled = false;
        toast(errText(err, '删除失败'));
      }
    }
  });

  /* ---------------- 编辑器 ---------------- */
  var editor = $('editor');
  var edHeading = $('edHeading');
  var edPostTitle = $('edPostTitle');
  var edPostTag = $('edPostTag');
  var edPostStatus = $('edPostStatus');
  var edPostSummary = $('edPostSummary');
  var edPostContent = $('edPostContent');
  var edHint = $('edHint');
  var edPreview = $('edPreview');

  function openEditor(row) {
    editingId = row ? row.id : null;
    edHeading.textContent = row ? '编辑文章' : '写新文章';
    edPostTitle.value = row ? row.title || '' : '';
    edPostTag.value = (row && row.tag) || '行业观察';
    edPostStatus.value = (row && row.status) || 'published';
    edPostSummary.value = row ? row.summary || '' : '';
    edPostContent.value = '';
    edHint.textContent = '';
    edHint.className = 'ed-hint';
    hide(edPreview);
    show(editor);

    if (row) {
      // 列表没有 content，单独取一次
      edHint.textContent = '正在读取正文…';
      YQ.cloud().database.from('articles').select('content').eq('id', row.id).maybeSingle()
        .then(function (res) {
          if (res && res.data) edPostContent.value = res.data.content || '';
          edHint.textContent = '';
        })
        .catch(function () { edHint.textContent = '正文读取失败，保存会覆盖原内容，请谨慎'; });
    }

    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    edPostTitle.focus();
  }

  function closeEditor() {
    hide(editor);
    editingId = null;
  }

  if ($('btnNew')) {
    $('btnNew').addEventListener('click', function () { openEditor(null); });
  }
  if ($('btnCloseEditor')) {
    $('btnCloseEditor').addEventListener('click', closeEditor);
  }

  if ($('btnPreview')) {
    $('btnPreview').addEventListener('click', function () {
      var md = edPostContent.value || '';
      if (!md.trim()) {
        toast('先写点正文再预览');
        return;
      }
      var render = window.YQ_MD || function (t) { return '<p>' + esc(t) + '</p>'; };
      edPreview.innerHTML = render(md);
      show(edPreview);
      edPreview.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  if (editor) {
    editor.addEventListener('submit', async function (e) {
      e.preventDefault();
      var title = (edPostTitle.value || '').trim();
      var content = (edPostContent.value || '').trim();
      var summary = (edPostSummary.value || '').trim();

      if (!title) {
        edHint.textContent = '标题不能为空';
        edHint.className = 'ed-hint bad';
        edPostTitle.focus();
        return;
      }
      if (!content) {
        edHint.textContent = '正文不能为空';
        edHint.className = 'ed-hint bad';
        edPostContent.focus();
        return;
      }

      var payload = {
        title: title,
        summary: summary || content.replace(/[#*\->\n]/g, ' ').replace(/\s+/g, ' ').slice(0, 90),
        content: content,
        tag: edPostTag.value,
        status: edPostStatus.value,
        updated_at: new Date().toISOString()
      };

      var save = $('btnSavePost');
      save.disabled = true;
      edHint.textContent = '正在保存…';
      edHint.className = 'ed-hint';

      try {
        var res;
        if (editingId) {
          res = await YQ.updateArticle(editingId, payload);
        } else {
          payload.author = '爻启网络科技';
          res = await YQ.createArticle(payload);
        }
        if (res.error) throw res.error;
        if (!res.data || !res.data.length) throw new Error('保存未生效：当前账号没有写入权限');

        edHint.textContent = '已保存';
        edHint.className = 'ed-hint ok';
        toast(payload.status === 'published' ? '已发布到官网' : '已存为草稿');
        closeEditor();
        loadPosts();
      } catch (err) {
        edHint.textContent = errText(err, '保存失败');
        edHint.className = 'ed-hint bad';
      }
      save.disabled = false;
    });
  }

  /* ---------------- 留资 ---------------- */
  var leadList = $('leadList');
  var leadCount = $('leadCount');
  var leadBadge = $('leadBadge');

  function leadRow(l) {
    return '<div class="adm-row lead-row">' +
      '<div class="lead-main">' +
        '<div class="lead-name">' + esc(l.name || '未留称呼') +
          (l.need_type ? '<span class="lead-type">' + esc(l.need_type) + '</span>' : '') +
        '</div>' +
        '<div class="lead-contact">' +
          (l.phone ? '<a href="tel:' + esc(l.phone) + '">' + esc(l.phone) + '</a>' : '') +
          (l.wechat ? '<span class="lc-wechat">微信：' + esc(l.wechat) + '</span>' : '') +
        '</div>' +
        (l.message ? '<div class="lead-msg">' + esc(l.message) + '</div>' : '') +
        '<div class="lead-time">' + esc(fmtTime(l.created_at)) + (l.source ? '　·　' + esc(l.source) : '') + '</div>' +
      '</div>' +
      '<div class="ar-actions">' +
        (l.phone ? '<button class="btn btn-outline" type="button" data-copy="' + esc(l.phone) + '">复制号码</button>' : '') +
      '</div>' +
    '</div>';
  }

  async function loadLeads() {
    if (!leadList) return;
    try {
      var res = await YQ.listLeads();
      if (res.error) throw res.error;
      allLeads = res.data || [];
      leadCount.textContent = '共 ' + allLeads.length + ' 条留资';
      if (leadBadge) leadBadge.textContent = String(allLeads.length);
      leadList.innerHTML = allLeads.length
        ? allLeads.map(leadRow).join('')
        : '<div class="lead-empty">还没有客户留资。<br><span style="font-size:12.5px">官网「填需求」目前是让客户复制文本发微信，不会自动入库。</span></div>';
    } catch (e) {
      leadCount.textContent = '';
      leadList.innerHTML = '<div class="lead-empty">留资读取失败：' + esc(errText(e, '请刷新重试')) + '</div>';
    }
  }

  if ($('btnReloadLeads')) $('btnReloadLeads').addEventListener('click', loadLeads);

  if (leadList) {
    leadList.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-copy]');
      if (!btn) return;
      copyText(btn.getAttribute('data-copy'))
        .then(function () { toast('已复制'); })
        .catch(function () { toast('复制失败，请手动记录'); });
    });
  }

  if ($('btnCopyLeads')) {
    $('btnCopyLeads').addEventListener('click', function () {
      if (!allLeads.length) { toast('还没有留资数据'); return; }
      var head = ['时间', '称呼', '手机', '微信', '需求类型', '需求描述'].join('\t');
      var lines = allLeads.map(function (l) {
        return [fmtTime(l.created_at), l.name || '', l.phone || '', l.wechat || '',
          l.need_type || '', (l.message || '').replace(/\s+/g, ' ')].join('\t');
      });
      copyText(head + '\n' + lines.join('\n'))
        .then(function () { toast('已复制 ' + allLeads.length + ' 条，可直接粘贴到 Excel'); })
        .catch(function () { toast('复制失败'); });
    });
  }

  boot();
})();
