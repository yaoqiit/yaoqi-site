/* ===========================================================
   烟台爻启网络科技 · 官网交互
   =========================================================== */
(function () {
  'use strict';

  /* 联系方式默认值；后台改过号码时由 site-edit.js 覆盖 */
  var WECHAT_ID = (window.__YQ_CONTACT__ && window.__YQ_CONTACT__.wechat) || '15605350855';
  var PHONE = (window.__YQ_CONTACT__ && window.__YQ_CONTACT__.phone) || '15605350855';

  window.addEventListener('yq:contact', function (e) {
    var d = (e && e.detail) || {};
    if (d.wechat) WECHAT_ID = String(d.wechat);
    if (d.phone) PHONE = String(d.phone);
  });

  /* ---------- 工具：复制文本 ---------- */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    // 兼容 http / 旧浏览器
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      ok ? resolve() : reject(new Error('copy failed'));
    });
  }

  /* ---------- 工具：轻提示 ---------- */
  var toastEl = document.getElementById('toast');
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('show');
    }, 2600);
  }

  /* ---------- 年份 ---------- */
  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* ---------- 移动端菜单 ---------- */
  var navToggle = document.getElementById('navToggle');
  var navLinks = document.getElementById('navLinks');
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', function () {
      var open = navLinks.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      navToggle.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
    });
    navLinks.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') {
        navLinks.classList.remove('open');
        navToggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  /* ---------- 复制微信号 ---------- */
  var copyBtns = document.querySelectorAll('[data-copy-wechat]');
  Array.prototype.forEach.call(copyBtns, function (btn) {
    btn.addEventListener('click', function () {
      copyText(WECHAT_ID)
        .then(function () {
          toast('微信号已复制：' + WECHAT_ID + '，打开微信添加好友即可');
        })
        .catch(function () {
          toast('复制失败，请手动记录微信号：' + WECHAT_ID);
        });
    });
  });

  /* ---------- 需求类型选择 ---------- */
  var pickWrap = document.getElementById('fType');
  var pickedType = '线上商城';
  if (pickWrap) {
    pickWrap.addEventListener('click', function (e) {
      var btn = e.target.closest('.pick-btn');
      if (!btn) return;
      Array.prototype.forEach.call(pickWrap.querySelectorAll('.pick-btn'), function (b) {
        b.classList.toggle('is-on', b === btn);
      });
      pickedType = btn.getAttribute('data-val') || '其他';
    });
  }

  /* ---------- 需求表单：整理 + 复制 ---------- */
  var form = document.getElementById('leadForm');
  var nameEl = document.getElementById('fName');
  var phoneEl = document.getElementById('fPhone');
  var msgEl = document.getElementById('fMsg');
  var hintEl = document.getElementById('formHint');

  function looksLikePhone(v) {
    var digits = v.replace(/[\s-]/g, '');
    if (/^\d+$/.test(digits)) {
      return /^1[3-9]\d{9}$/.test(digits);
    }
    return v.length >= 5; // 微信号等非纯数字输入，宽松放行
  }

  function setHint(text, state) {
    if (!hintEl) return;
    hintEl.textContent = text;
    hintEl.className = 'form-hint' + (state ? ' ' + state : '');
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();

      var name = (nameEl.value || '').trim();
      var contact = (phoneEl.value || '').trim();
      var msg = (msgEl.value || '').trim();

      if (!contact || !looksLikePhone(contact)) {
        phoneEl.classList.add('is-bad');
        phoneEl.focus();
        setHint('请填一个能联系到你的手机号或微信号', 'bad');
        return;
      }
      phoneEl.classList.remove('is-bad');

      var lines = [
        '【小程序定制需求】',
        '称呼：' + (name || '（未填）'),
        '联系方式：' + contact,
        '想做类型：' + pickedType,
        '需求描述：' + (msg || '（想先电话聊一下）'),
        '—— 来自爻启网络科技官网'
      ];
      var text = lines.join('\n');

      copyText(text)
        .then(function () {
          setHint('需求已复制 ✓ 打开微信粘贴发给 ' + WECHAT_ID + '，我们马上回你', 'ok');
          toast('需求已复制，去微信粘贴发送即可');
        })
        .catch(function () {
          setHint('浏览器不允许自动复制，请手动复制下方文本发给我们', 'bad');
          showManualCopy(text);
        });

      // 尽力入库：写入成功客户会出现在后台「客户留资」；失败不影响上面的复制流程
      trySendLead({ name: name, phone: contact, need_type: pickedType, message: msg });

      // 即时邮件通知：把这条需求立刻发到公司邮箱，失败不影响上面的复制/入库主流程
      tryMailNotify({ name: name, phone: contact, need_type: pickedType, message: msg, kind: '留资' });
    });
  }

  /* 留资入库：优先写自建后端 /api/leads，失败再退回云开发（老部署仍可用） */
  function trySendLead(data) {
    var payload = {
      name: data.name || '未留称呼',
      phone: data.phone,
      need_type: data.need_type,
      message: data.message || '',
      source: '官网表单'
    };

    try {
      fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
        .then(function (r) {
          if (!r.ok) throw new Error('api ' + r.status);
          return r.json();
        })
        .then(function (res) {
          if (res && res.ok) console.info('[lead] 已入库', res.id || '');
          else legacyInsert(payload);
        })
        .catch(function () { legacyInsert(payload); });
    } catch (e) {
      legacyInsert(payload);
    }
  }

  function legacyInsert(payload) {
    if (!window.YQ || typeof window.YQ.cloud !== 'function') return;
    try {
      window.YQ.cloud()
        .database.from('leads')
        .insert({
          name: payload.name,
          phone: payload.phone,
          need_type: payload.need_type,
          message: payload.message || null,
          source: '官网表单'
        })
        .then(function (res) {
          if (!res || res.error) console.info('[lead] 未入库（正常，当前环境仅支持复制发送）');
        })
        .catch(function () { /* 忽略：入库不是主流程 */ });
    } catch (e) { /* 忽略 */ }
  }

  /* 即时邮件通知：调用云函数把留资发到公司邮箱，全程不阻塞主流程 */
  function tryMailNotify(data) {
    if (!window.YQ || typeof window.YQ.notifyMail !== 'function') return;
    try {
      window.YQ.notifyMail(data)
        .then(function (res) {
          console.info('[mail] 通知结果', res && res.sent ? '已发送' : '未发送');
        })
        .catch(function () { console.info('[mail] 通知失败（不影响提交）'); });
    } catch (e) { /* 忽略：通知不是主流程 */ }
  }

  /* 复制失败时，给一个可手动选中的文本框 */
  function showManualCopy(text) {
    if (document.getElementById('manualCopy')) return;
    var box = document.createElement('div');
    box.id = 'manualCopy';
    box.style.marginTop = '12px';
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.rows = 6;
    ta.readOnly = true;
    ta.style.cssText =
      'width:100%;font:inherit;font-size:13px;line-height:1.7;padding:12px;border-radius:12px;' +
      'border:1.5px solid #ece7f8;background:#fbfaff;color:#16122e;resize:vertical';
    box.appendChild(ta);
    form.appendChild(box);
    ta.focus();
    ta.select();
  }

  /* ---------- 滚动进入动画 ---------- */
  var revealTargets = document.querySelectorAll(
    '.sec-head, .svc-card, .price-main, .pay-steps, .flow li, .why-item, .lead-form, .contact-card, .faq details, .also, .cta-inner,' +
    '.price-card, .pay-card, .form-card, .why-list, .cta-actions'
  );

  if ('IntersectionObserver' in window) {
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce) {
      Array.prototype.forEach.call(revealTargets, function (el, i) {
        el.classList.add('reveal');
        el.style.transitionDelay = (i % 4) * 70 + 'ms';
      });
      var io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add('in');
              io.unobserve(entry.target);
            }
          });
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.06 }
      );
      Array.prototype.forEach.call(revealTargets, function (el) { io.observe(el); });
    }
  }

  /* ---------- FAQ 手风琴：一次只开一个 ---------- */
  var faqItems = document.querySelectorAll('.faq details');
  Array.prototype.forEach.call(faqItems, function (item) {
    item.addEventListener('toggle', function () {
      if (!item.open) return;
      Array.prototype.forEach.call(faqItems, function (other) {
        if (other !== item) other.open = false;
      });
    });
  });

  /* ---------- 电话链接埋点（无第三方统计，仅防止误触） ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('a[href^="tel:"]'), function (a) {
    a.addEventListener('click', function () {
      a.setAttribute('data-tapped', '1');
    });
  });
})();
