/* ===========================================================
   前台排版渲染
   读取 /api/site + /api/schema，把后台保存的文案、图片、
   板块顺序与显隐应用到页面上。
   不改动 HTML 结构，取不到配置时页面保持原样（静态内容兜底）。
   =========================================================== */
(function () {
  'use strict';

  var BASE = '';

  function api(path) {
    return fetch(BASE + path, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  /* 只替换直接文本节点，保留内部 svg / span / strong 等元素 */
  function setText(el, value) {
    var textNodes = [];
    for (var i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 3) textNodes.push(el.childNodes[i]);
    }
    if (textNodes.length) {
      textNodes[0].nodeValue = value;
      for (var j = 1; j < textNodes.length; j++) textNodes[j].nodeValue = '';
    } else {
      el.appendChild(document.createTextNode(value));
    }
  }

  function setImage(el, url) {
    if (!url) return;
    el.setAttribute('src', url);
    el.removeAttribute('srcset');
    var a = el.closest('a');
    if (a && (a.getAttribute('href') || '').match(/\.(jpe?g|png|webp|gif)$/i)) {
      a.setAttribute('href', url);
    }
  }

  function applyContent(content, fields) {
    if (!content || !fields) return;
    for (var i = 0; i < fields.length; i++) {
      var fd = fields[i];
      var val = content[fd.key];
      if (val === undefined || val === null || val === '') continue;
      var el = document.querySelector(fd.sel);
      if (!el) continue;

      if (fd.type === 'image') {
        setImage(el, val);
      } else if (fd.type === 'html') {
        el.innerHTML = val;
      } else {
        setText(el, val);
      }
    }
  }

  /* 电话 / 微信号同步给所有联系入口 */
  function syncContact(content) {
    var phone = content['contact.phone'];
    var wechat = content['contact.wechat'];
    if (phone) {
      var digits = String(phone).replace(/\D/g, '');
      if (digits) {
        var links = document.querySelectorAll('a[href^="tel:"]');
        for (var i = 0; i < links.length; i++) {
          links[i].setAttribute('href', 'tel:' + digits);
        }
      }
    }
    if (phone || wechat) {
      window.__YQ_CONTACT__ = {
        phone: phone ? String(phone).replace(/\D/g, '') : '',
        wechat: wechat ? String(wechat).replace(/\s+/g, '') : ''
      };
      try {
        window.dispatchEvent(new CustomEvent('yq:contact', { detail: window.__YQ_CONTACT__ }));
      } catch (e) {
        /* 老浏览器忽略 */
      }
    }
  }

  function applyBlocks(blocks, blockSchema) {
    if (!blocks || !blocks.length || !blockSchema) return;

    var selMap = {};
    for (var i = 0; i < blockSchema.length; i++) selMap[blockSchema[i].key] = blockSchema[i].sel;

    var ordered = blocks.slice().sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
    /* PC 端 main 有 id，手机端没有，两级兜底 */
    var main = document.getElementById('main') || document.querySelector('main');
    if (!main) return;

    var firstParent = null;
    ordered.forEach(function (b) {
      var el = document.querySelector(selMap[b.key] || '');
      if (!el) return;
      if (!firstParent && el.parentNode) firstParent = el.parentNode;
      el.style.display = b.visible === false ? 'none' : '';
      el.setAttribute('data-block', b.key);
    });

    if (!firstParent) return;

    /* 只重排原属同一容器的板块，避免把别的区块搬错位置 */
    ordered.forEach(function (b) {
      var el = document.querySelector(selMap[b.key] || '');
      if (el && el.parentNode === firstParent) firstParent.appendChild(el);
    });
  }

  function run() {
    Promise.all([api('/api/site'), api('/api/schema')]).then(function (res) {
      var site = res[0];
      var schema = res[1];
      if (!site) return;
      if (schema) {
        applyContent(site.content, schema.fields);
        applyBlocks(site.blocks, schema.blocks);
      }
      syncContact(site.content || {});
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
