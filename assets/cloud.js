/* ===========================================================
   云服务接入层（全站共用）
   - 只暴露前端可公开的 publicConfig，不含任何长期密钥
   - 所有页面共用同一个客户端实例
   =========================================================== */
window.YQ = (function () {
  'use strict';

  var CONFIG = {
    endpoint: 'https://wbapp-5n4srzxovc6ffnlkgktogg.app.workbuddy.host',
    publishableKey: 'wbpk_5N4sRZxOvc6ffnLkgKtoGG_KQUHYismC2v503BRNZqsVpnYDoxikNpv',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth'
  };

  /* 云接口只放行「平台域名 + localhost」这两个来源。
     站点部署到自有服务器时（如 http://IP:8082），浏览器直连会被跨域拦下，
     表现为登录按钮报 Failed to fetch。
     这里的做法：自有服务器上改走同源路径 /.cloud/，由 nginx 反代到 CloudBase
     网关的 /.cloud 路由（→ cloudProxy 云函数 → 平台），浏览器视为同源请求。

     ⚠️ endpoint 只能写 origin，绝不能带 /.cloud 后缀。
     SDK 内部模块路径常量本身已经是 `/.cloud/database/rest`、`/.cloud/auth`，
     它用 `${endpoint}${模块路径}` 做字符串拼接（不是 new URL 相对解析）。
     endpoint 再带 /.cloud 就会拼成 /.cloud/.cloud/database/rest/… → nginx 404，
     文章详情、后台登录全部报「加载失败」。2026-11-22 实测确认。 */
  var PLATFORM_HOST = 'wbapp-5n4srzxovc6ffnlkgktogg.app.workbuddy.host';
  var CLOUDBASE_HOST = 'dead-tern-d4gs67nxm72ba14f9-1365336761.tcloudbaseapp.com';
  var onOwnServer = /^https?:$/.test(location.protocol) &&
    location.hostname !== PLATFORM_HOST && location.hostname !== CLOUDBASE_HOST;

  if (onOwnServer) {
    CONFIG.endpoint = location.origin;   // 只到 origin；/.cloud 由 SDK 模块路径自带
  }

  var client = null;

  function cloud() {
    if (client) return client;
    if (!window.WorkBuddyCloud || typeof window.WorkBuddyCloud.createWorkBuddyCloud !== 'function') {
      throw new Error('云服务 SDK 未加载，请刷新页面重试');
    }
    client = window.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: CONFIG.endpoint,
      oauthRelayBaseUrl: CONFIG.oauthRelayBaseUrl,
      publishableKey: CONFIG.publishableKey
    });
    return client;
  }

  /* ---------- 文章：公开读取 ---------- */
  function listPublished(options) {
    var opts = options || {};
    var limit = opts.limit || 50;
    var q = cloud()
      .database.from('articles')
      .select('id,title,summary,tag,created_at')
      .eq('status', 'published')
      .order('created_at', { ascending: false })
      .limit(limit);
    return q;
  }

  function getArticle(id) {
    return cloud()
      .database.from('articles')
      .select('id,title,summary,content,tag,author,created_at,updated_at')
      .eq('id', id)
      .eq('status', 'published')
      .maybeSingle();
  }

  /* ---------- 文章：后台读写（需登录） ---------- */
  function listAllArticles() {
    return cloud()
      .database.from('articles')
      .select('id,title,summary,tag,status,created_at,updated_at')
      .order('created_at', { ascending: false })
      .limit(200);
  }

  function createArticle(row) {
    return cloud().database.from('articles').insert(row).select();
  }

  function updateArticle(id, patch) {
    return cloud().database.from('articles').update(patch).eq('id', id).select();
  }

  function deleteArticle(id) {
    return cloud().database.from('articles').delete().eq('id', id).select();
  }

  /* ---------- 留资 ---------- */
  function listLeads() {
    return cloud()
      .database.from('leads')
      .select('id,name,phone,wechat,need_type,message,source,created_at')
      .order('created_at', { ascending: false })
      .limit(300);
  }

  /* ---------- 留资/下单 即时邮件通知 ----------
     走公开的云函数网关，前端不带任何密钥；邮箱账号与授权码只存在云函数环境变量。
     网关地址为公开入口，与官网静态资源同属一个云环境。 */
  var MAIL_GATEWAY = 'https://dead-tern-d4gs67nxm72ba14f9-1365336761.ap-shanghai.app.tcloudbase.com/lead-mail';
  // 自有服务器上直连网关会被 CORS 拦（网关只回显静态站域名），改走同源；
  // nginx 已把 /.cloud-lead-mail 反代到网关的 /lead-mail 路由。
  if (onOwnServer) {
    MAIL_GATEWAY = location.origin + '/.cloud-lead-mail';
  }

  function notifyMail(data) {
    var d = data || {};
    var payload = {
      name: d.name || '',
      contact: d.phone || d.contact || '',
      needType: d.need_type || d.needType || '',
      message: d.message || '',
      source: d.source || '官网表单',
      kind: d.kind || '留资',
      website: ''   // 蜜罐字段：真人不可见也不会填，机器人乱填会被云函数静默丢弃
    };
    return fetch(MAIL_GATEWAY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.json().catch(function () { return {}; });
    });
  }

  /* ---------- 站点键值配置（管理员标记等） ---------- */
  function getSetting(key) {
    return cloud().database.from('settings').select('key,value').eq('key', key).maybeSingle();
  }

  function setSetting(key, value) {
    return cloud().database.from('settings').upsert({ key: key, value: value }).select();
  }

  /* ---------- 鉴权 ---------- */
  function getSession() {
    return cloud().auth.getSession();
  }

  function sendLoginCode(email) {
    return cloud().auth.sendOtp({ email: email });
  }

  function verifyLoginCode(pending, token) {
    return cloud().auth.verifyOtp({
      email: pending.email,
      verificationId: pending.verificationId,
      isExistingUser: pending.isExistingUser,
      token: token
    });
  }

  function signOut() {
    return cloud().auth.signOut();
  }

  return {
    config: CONFIG,
    cloud: cloud,
    listPublished: listPublished,
    getArticle: getArticle,
    listAllArticles: listAllArticles,
    createArticle: createArticle,
    updateArticle: updateArticle,
    deleteArticle: deleteArticle,
    listLeads: listLeads,
    notifyMail: notifyMail,
    getSetting: getSetting,
    setSetting: setSetting,
    getSession: getSession,
    sendLoginCode: sendLoginCode,
    verifyLoginCode: verifyLoginCode,
    signOut: signOut
  };
})();
