/* ===========================================================
   分享码透传
   本站通过带 sharecode 的链接访问，内部跳转必须继续携带，
   否则会被服务端判为「链接不完整」。
   =========================================================== */
(function () {
  'use strict';

  var KEY = 'yq_sharecode';
  var sc = null;

  try {
    var fromUrl = new URLSearchParams(location.search).get('sharecode');
    if (fromUrl) {
      sc = fromUrl;
      try { localStorage.setItem(KEY, fromUrl); } catch (e) { /* 隐私模式忽略 */ }
    } else {
      try { sc = localStorage.getItem(KEY); } catch (e) { sc = null; }
    }
  } catch (e) {
    sc = null;
  }

  if (!sc) return;
  window.YQ_SC = sc;

  function fix(a) {
    var h = a.getAttribute('href');
    if (!h) return;
    if (h.charAt(0) === '#' || h.charAt(0) === '?') return;
    if (/^(https?:|tel:|mailto:|javascript:)/i.test(h)) return;
    if (h.indexOf('sharecode=') !== -1) return;

    // 带锚点的链接（index.html#contact）参数必须插在 # 之前，否则会被当成锚点的一部分
    var i = h.indexOf('#');
    var base = i === -1 ? h : h.slice(0, i);
    var hash = i === -1 ? '' : h.slice(i);
    a.setAttribute(
      'href',
      base + (base.indexOf('?') === -1 ? '?' : '&') + 'sharecode=' + encodeURIComponent(sc) + hash
    );
  }

  function fixAll() {
    var list = document.querySelectorAll('a[href]');
    for (var i = 0; i < list.length; i++) fix(list[i]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fixAll);
  } else {
    fixAll();
  }

  // 文章卡片等动态插入的链接
  if (window.MutationObserver) {
    var queued = false;
    var mo = new MutationObserver(function () {
      if (queued) return;
      queued = true;
      setTimeout(function () { queued = false; fixAll(); }, 40);
    });
    var start = function () { mo.observe(document.body, { childList: true, subtree: true }); };
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
  }
})();
