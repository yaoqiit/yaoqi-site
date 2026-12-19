/* ===========================================================
   PC 端微信扫码支付（Native）
   -----------------------------------------------------------
   设计要点：
   1. 按钮默认 hidden，只有 /api/pay/config 返回 enabled 才显示 ——
      支付没配置时页面与原来一模一样，不会出现「点了没反应」的死按钮。
   2. 金额只显示服务端给的值，前端不参与计算。
   3. 二维码用本地 qrcode.min.js 渲染（不依赖任何外网服务）。
   4. 轮询 2 秒一次；页面切到后台时暂停，切回来立刻补查一次。
   5. 关闭弹窗或过期后停止定时器，避免后台空转。
   =========================================================== */
(function () {
  'use strict';

  var btn = document.getElementById('payDeposit');
  if (!btn) return;

  var cfg = null;           // 服务端配置
  var pollTimer = null;     // 轮询定时器
  var orderNo = '';         // 当前订单号
  var qrObj = null;         // QRCode 实例
  var modal = null;         // 弹窗根节点
  var deadline = 0;         // 二维码过期时间戳

  /* ---------------- 工具 ---------------- */

  function jsonFetch(url, opts) {
    return fetch(url, opts || {}).then(function (r) {
      return r.json().then(function (d) {
        return { ok: r.ok, status: r.status, data: d };
      });
    });
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* ---------------- 弹窗 ---------------- */

  function buildModal() {
    if (modal) return modal;

    modal = el('div', 'pay-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'payModalTitle');

    var card = el('div', 'pay-modal-card');

    var close = el('button', 'pay-modal-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭');
    close.addEventListener('click', closeModal);

    var h = el('h3', 'pay-modal-title', '微信扫码支付');
    h.id = 'payModalTitle';

    var amt = el('p', 'pay-modal-amt');
    amt.appendChild(el('span', 'cur', '¥'));
    var amtNum = el('strong', null, '490.00');
    amtNum.id = 'payAmt';
    amt.appendChild(amtNum);

    var qr = el('div', 'pay-qr');
    qr.id = 'payQr';

    var tip = el('p', 'pay-modal-tip', '打开微信「扫一扫」，对准二维码完成支付');
    tip.id = 'payTip';

    var meta = el('p', 'pay-modal-meta');
    meta.appendChild(document.createTextNode('订单号 '));
    var noSpan = el('code', null, '—');
    noSpan.id = 'payNo';
    meta.appendChild(noSpan);

    var retry = el('button', 'btn btn-primary btn-block', '重新生成二维码');
    retry.type = 'button';
    retry.id = 'payRetry';
    retry.hidden = true;
    retry.addEventListener('click', function () { startOrder(); });

    var note = el('p', 'pay-modal-note', '支付完成后页面会自动提示。如有疑问，电话/微信 15605350855。');

    card.appendChild(close);
    card.appendChild(h);
    card.appendChild(amt);
    card.appendChild(qr);
    card.appendChild(tip);
    card.appendChild(meta);
    card.appendChild(retry);
    card.appendChild(note);
    modal.appendChild(card);

    /* 点遮罩关闭 */
    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeModal();
    });

    document.body.appendChild(modal);
    return modal;
  }

  function openModal() {
    buildModal();
    modal.classList.add('is-open');
    document.body.classList.add('pay-locked');
    var closeBtn = modal.querySelector('.pay-modal-close');
    if (closeBtn) closeBtn.focus();
  }

  function closeModal() {
    stopPolling();
    if (modal) modal.classList.remove('is-open');
    document.body.classList.remove('pay-locked');
  }

  /* ---------------- 二维码 ---------------- */

  function renderQr(codeUrl) {
    var box = document.getElementById('payQr');
    if (!box) return;
    box.innerHTML = '';
    if (typeof QRCode === 'undefined') {
      box.textContent = '二维码组件未加载，请刷新页面重试';
      return;
    }
    qrObj = new QRCode(box, {
      text: codeUrl,
      width: 208,
      height: 208,
      correctLevel: QRCode.CorrectLevel.M
    });
  }

  function setTip(text, kind) {
    var tip = document.getElementById('payTip');
    if (!tip) return;
    tip.textContent = text;
    tip.className = 'pay-modal-tip' + (kind ? ' is-' + kind : '');
  }

  /* ---------------- 下单 ---------------- */

  function startOrder() {
    var retry = document.getElementById('payRetry');
    if (retry) retry.hidden = true;
    setTip('正在生成订单…', '');
    renderQr('');

    jsonFetch('/api/pay/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }).then(function (r) {
      if (!r.ok || !r.data.codeUrl) {
        var m = (r.data && r.data.message) || '下单失败';
        setTip(m + '，可加微信 15605350855 直接沟通', 'error');
        if (retry) retry.hidden = false;
        return;
      }

      orderNo = r.data.outTradeNo;
      deadline = new Date(r.data.expiresAt).getTime();

      var noSpan = document.getElementById('payNo');
      if (noSpan) noSpan.textContent = orderNo;
      var amtNum = document.getElementById('payAmt');
      if (amtNum) amtNum.textContent = r.data.amountText;

      renderQr(r.data.codeUrl);
      setTip('打开微信「扫一扫」，对准二维码完成支付', '');
      startPolling();
    }).catch(function () {
      setTip('网络异常，请检查网络后重试', 'error');
      if (retry) retry.hidden = false;
    });
  }

  /* ---------------- 轮询 ---------------- */

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(checkStatus, 2000);
  }

  function checkStatus() {
    if (!orderNo) return;
    if (document.hidden) return;          /* 切到后台不查，省流量也省上游 */

    jsonFetch('/api/pay/status?no=' + encodeURIComponent(orderNo))
      .then(function (r) {
        var d = r.data || {};
        if (d.status === 'paid') {
          stopPolling();
          onPaid(d);
          return;
        }
        if (d.status === 'closed') {
          stopPolling();
          setTip('二维码已过期，请点下方按钮重新生成', 'warn');
          var retry = document.getElementById('payRetry');
          if (retry) retry.hidden = false;
          return;
        }
        /* 本地超时兜底：即使服务端没及时关单，前端也不再无意义地扫旧码 */
        if (deadline && Date.now() > deadline) {
          stopPolling();
          setTip('二维码已过期，请点下方按钮重新生成', 'warn');
          var rt = document.getElementById('payRetry');
          if (rt) rt.hidden = false;
        }
      })
      .catch(function () { /* 单次失败不中断轮询 */ });
  }

  function onPaid(d) {
    var box = document.getElementById('payQr');
    if (box) {
      box.innerHTML = '';
      var ok = el('div', 'pay-ok');
      ok.appendChild(el('span', 'pay-ok-icon', '✓'));
      ok.appendChild(el('strong', null, '支付成功'));
      ok.appendChild(el('small', null, '定金 ¥' + (d.amountText || '490.00') + ' 已到账'));
      box.appendChild(ok);
    }
    setTip('我们会尽快联系你确认需求，请留意来电或微信消息', 'ok');
    var meta = document.getElementById('payNo');
    if (meta && d.outTradeNo) meta.textContent = d.outTradeNo;
  }

  /* ---------------- 事件 ---------------- */

  btn.addEventListener('click', function (e) {
    e.preventDefault();
    openModal();
    if (!orderNo) startOrder();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modal && modal.classList.contains('is-open')) closeModal();
  });

  /* 从后台切回来立刻补查一次，避免用户付完款盯着旧界面 */
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && orderNo && pollTimer) checkStatus();
  });

  /* ---------------- 初始化：只有配置齐全才显示按钮 ---------------- */

  jsonFetch('/api/pay/config').then(function (r) {
    var c = r.data || {};
    cfg = c;
    if (c.enabled) {
      btn.hidden = false;
      var amt = document.getElementById('payBtnAmt');
      if (amt) amt.textContent = c.amountText;
    } else if (window.console) {
      console.info('[pay] 在线支付未开通，缺：', (c.missing || []).join(', '));
    }
  }).catch(function () { /* 接口不可用时保持隐藏，不影响页面其他功能 */ });
})();
