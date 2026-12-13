/*!
 * 简信广告 SDK (JianXin Ads SDK) v1.0.0
 *
 * 流量主接入：在页面中引入本脚本，用广告位 ID 加载广告。
 * 广告位在简信流量主后台创建并审核通过后即可下发广告；
 * 联调阶段可使用测试广告位 ID "test"（支持全部广告形式）。
 *
 * 快速开始：
 *   <script src="https://api.jianim.com/sdk/jianxin-ads.js"></script>
 *   <div id="ad-banner"></div>
 *   <script>
 *     JianXinAds.loadBanner({
 *       placementId: '你的广告位ID',
 *       container: '#ad-banner',
 *       onLoad: function () {},
 *       onError: function (err) { console.warn(err.code, err.message); }
 *     });
 *   </script>
 *
 * 支持形式：banner 横幅 / interstitial 插屏 / rewarded 激励视频 /
 *           native 原生 / splash 开屏
 * 文档：https://api.jianim.com/sdk/docs
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';
  var DEFAULT_API = 'https://api.jianim.com';
  var config = { apiBase: null, debug: false };

  function log() {
    if (config.debug && global.console) {
      console.log.apply(console, ['[JianXinAds]'].concat([].slice.call(arguments)));
    }
  }

  function apiBase() {
    if (config.apiBase) return config.apiBase.replace(/\/$/, '');
    var scripts = document.getElementsByTagName('script');
    for (var i = scripts.length - 1; i >= 0; i--) {
      var m = (scripts[i].src || '').match(/^(https?:\/\/[^/]+)\/sdk\/jianxin-ads\.js/);
      if (m) return m[1];
    }
    return DEFAULT_API;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ---------------- 样式（注入一次） ---------------- */
  var styleInjected = false;
  function injectStyle() {
    if (styleInjected) return;
    styleInjected = true;
    var css = [
      '.jxad{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;box-sizing:border-box}',
      '.jxad *{box-sizing:border-box}',
      '.jxad-label{position:absolute;left:0;bottom:0;background:rgba(0,0,0,.45);color:#fff;font-size:10px;padding:1px 5px;border-radius:0 4px 0 0;z-index:3;pointer-events:none}',
      '.jxad-close{position:absolute;top:6px;right:6px;width:22px;height:22px;border:0;border-radius:50%;background:rgba(0,0,0,.45);color:#fff;font-size:14px;line-height:22px;text-align:center;cursor:pointer;z-index:4;padding:0}',
      '.jxad-img{width:100%;height:100%;object-fit:cover;display:block}',
      '.jxad-fallback{display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:linear-gradient(120deg,#07c160,#0aa34f 55%,#078a43);color:#fff;font-weight:700}',
      /* 横幅 */
      '.jxad-banner{position:relative;width:100%;max-width:640px;aspect-ratio:6.4/1;min-height:56px;border-radius:8px;overflow:hidden;cursor:pointer;background:#f2f2f2}',
      '.jxad-banner-text{position:absolute;left:0;right:0;bottom:0;padding:18px 12px 8px;background:linear-gradient(transparent,rgba(0,0,0,.55));color:#fff;z-index:2}',
      '.jxad-banner-title{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      /* 原生 */
      '.jxad-native{position:relative;background:#fff;border:1px solid #eee;border-radius:10px;overflow:hidden;cursor:pointer;max-width:640px}',
      '.jxad-native-img{width:100%;aspect-ratio:16/9;background:#f2f2f2}',
      '.jxad-native-body{padding:12px 14px 14px}',
      '.jxad-native-title{font-size:16px;font-weight:600;color:#222;line-height:1.45}',
      '.jxad-native-desc{font-size:13px;color:#888;margin-top:5px;line-height:1.55}',
      '.jxad-native-cta{display:inline-block;margin-top:10px;background:#07c160;color:#fff;font-size:13px;padding:6px 16px;border-radius:15px}',
      /* 全屏类（插屏/激励/开屏） */
      '.jxad-overlay{position:fixed;inset:0;background:rgba(0,0,0,.72);z-index:2147483000;display:flex;align-items:center;justify-content:center}',
      '.jxad-card{position:relative;width:min(88vw,420px);background:#fff;border-radius:14px;overflow:hidden;cursor:pointer}',
      '.jxad-card-img{width:100%;aspect-ratio:4/3;background:#f2f2f2}',
      '.jxad-card-body{padding:16px 18px 20px;text-align:center}',
      '.jxad-card-title{font-size:18px;font-weight:700;color:#222;line-height:1.4}',
      '.jxad-card-desc{font-size:14px;color:#888;margin-top:7px;line-height:1.6}',
      '.jxad-card-cta{display:block;margin-top:16px;background:#07c160;color:#fff;font-size:16px;font-weight:600;padding:12px;border-radius:8px}',
      '.jxad-full{position:fixed;inset:0;z-index:2147483000;background:#000;cursor:pointer}',
      '.jxad-full-img{width:100%;height:100%;object-fit:cover}',
      '.jxad-full-text{position:absolute;left:0;right:0;bottom:0;padding:60px 22px 34px;background:linear-gradient(transparent,rgba(0,0,0,.72));color:#fff;z-index:2}',
      '.jxad-full-title{font-size:24px;font-weight:700;line-height:1.35}',
      '.jxad-full-desc{font-size:15px;opacity:.92;margin-top:8px;line-height:1.6}',
      '.jxad-skip{position:absolute;top:16px;right:16px;background:rgba(0,0,0,.5);color:#fff;border:0;border-radius:16px;padding:7px 16px;font-size:14px;cursor:pointer;z-index:5}',
      '.jxad-progress{position:absolute;top:0;left:0;height:3px;background:#07c160;z-index:6;transition:width .2s linear}',
      '.jxad-count{position:absolute;top:16px;left:16px;background:rgba(0,0,0,.5);color:#fff;border-radius:16px;padding:7px 14px;font-size:14px;z-index:5}',
    ].join('\n');
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
  }

  /* ---------------- 网络 ---------------- */
  function requestAd(placementId, format, scene) {
    var url = apiBase() + '/api/ads/serve?placementId=' + encodeURIComponent(placementId) +
      '&format=' + encodeURIComponent(format) +
      (scene ? '&scene=' + encodeURIComponent(scene) : '');
    return fetch(url, { credentials: 'omit', cache: 'no-store' }).then(function (res) {
      return res.json().then(function (json) {
        if (!res.ok || !json.ok) {
          var err = new Error((json && json.error) || ('广告请求失败（' + res.status + '）'));
          err.code = (json && json.code) || 'NO_FILL';
          throw err;
        }
        return json.data;
      });
    }, function () {
      var err = new Error('网络连接失败');
      err.code = 'NETWORK';
      throw err;
    });
  }

  function track(token, event) {
    try {
      fetch(apiBase() + '/api/ads/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token, event: event }),
        credentials: 'omit',
        keepalive: true,
      }).catch(function () {});
    } catch (e) { /* 追踪失败不影响展示 */ }
    log('track', event, token);
  }

  /* ---------------- 广告对象 ---------------- */
  function Ad(data, opts) {
    this.data = data;
    this.creative = data.creative || {};
    this.opts = opts || {};
    this.el = null;
    this.destroyed = false;
    this._impressed = false;
    this._observer = null;
    this._timers = [];
  }
  Ad.prototype.reportImpression = function () {
    if (this._impressed) return;
    this._impressed = true;
    track(this.data.token, 'impression');
    if (this.opts.onImpression) this.opts.onImpression();
  };
  Ad.prototype.reportClick = function () {
    track(this.data.token, 'click');
    if (this.opts.onClick) this.opts.onClick();
  };
  Ad.prototype.open = function () {
    this.reportClick();
    if (this.creative.landingUrl) {
      global.open(this.creative.landingUrl, '_blank', 'noopener');
    }
  };
  Ad.prototype.destroy = function () {
    this.destroyed = true;
    this._timers.forEach(clearInterval);
    this._timers = [];
    if (this._observer) { this._observer.disconnect(); this._observer = null; }
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
    this.el = null;
  };
  Ad.prototype._watchImpression = function (el) {
    var self = this;
    if (typeof IntersectionObserver === 'undefined') { this.reportImpression(); return; }
    this._observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting && en.intersectionRatio >= 0.5) {
          self.reportImpression();
          if (self._observer) self._observer.disconnect();
        }
      });
    }, { threshold: [0.5] });
    this._observer.observe(el);
  };
  Ad.prototype._creativeImg = function (cls, fontSize) {
    if (this.creative.imageUrl) {
      return '<img class="' + cls + '" src="' + esc(this.creative.imageUrl) + '" alt="">';
    }
    var initial = esc((this.creative.title || '简').charAt(0));
    return '<div class="jxad-fallback" style="font-size:' + (fontSize || 40) + 'px">' + initial + '</div>';
  };

  function resolveContainer(container) {
    if (!container) return null;
    if (typeof container === 'string') return document.querySelector(container);
    return container;
  }
  function fail(opts, err) {
    log('error', err.code, err.message);
    if (opts && opts.onError) opts.onError({ code: err.code || 'NO_FILL', message: err.message });
    throw err;
  }
  function needPlacement(opts) {
    if (!opts || !opts.placementId) {
      var err = new Error('缺少 placementId（广告位 ID）');
      err.code = 'PLACEMENT_NOT_FOUND';
      return err;
    }
    return null;
  }

  /* ---------------- 横幅 ---------------- */
  function loadBanner(opts) {
    opts = opts || {};
    var bad = needPlacement(opts);
    if (bad) return Promise.reject().catch(function () { fail(opts, bad); });
    var container = resolveContainer(opts.container);
    if (!container) {
      var err = new Error('未找到横幅广告容器 container');
      err.code = 'CONTAINER_NOT_FOUND';
      return Promise.reject().catch(function () { fail(opts, err); });
    }
    injectStyle();
    return requestAd(opts.placementId, 'banner', opts.scene).then(function (data) {
      var ad = new Ad(data, opts);
      var el = document.createElement('div');
      el.className = 'jxad jxad-banner';
      el.innerHTML =
        ad._creativeImg('jxad-img', 30) +
        '<div class="jxad-banner-text"><div class="jxad-banner-title">' + esc(ad.creative.title) + '</div></div>' +
        '<span class="jxad-label">广告</span>' +
        '<button class="jxad-close" aria-label="关闭广告">×</button>';
      container.appendChild(el);
      ad.el = el;
      el.addEventListener('click', function () { ad.open(); });
      el.querySelector('.jxad-close').addEventListener('click', function (e) {
        e.stopPropagation();
        track(data.token, 'close');
        ad.destroy();
        if (opts.onClose) opts.onClose();
      });
      ad._watchImpression(el);
      if (opts.onLoad) opts.onLoad(ad);
      return ad;
    }).catch(function (err) { fail(opts, err); });
  }

  /* ---------------- 原生 ---------------- */
  function loadNative(opts) {
    opts = opts || {};
    var bad = needPlacement(opts);
    if (bad) return Promise.reject().catch(function () { fail(opts, bad); });
    var container = resolveContainer(opts.container);
    if (!container) {
      var err = new Error('未找到原生广告容器 container');
      err.code = 'CONTAINER_NOT_FOUND';
      return Promise.reject().catch(function () { fail(opts, err); });
    }
    injectStyle();
    return requestAd(opts.placementId, 'native', opts.scene).then(function (data) {
      var ad = new Ad(data, opts);
      var el = document.createElement('div');
      el.className = 'jxad jxad-native';
      el.innerHTML =
        '<div class="jxad-native-img">' + ad._creativeImg('jxad-img', 44) + '</div>' +
        '<div class="jxad-native-body">' +
          '<div class="jxad-native-title">' + esc(ad.creative.title) + '</div>' +
          (ad.creative.desc ? '<div class="jxad-native-desc">' + esc(ad.creative.desc) + '</div>' : '') +
          '<span class="jxad-native-cta">查看详情</span>' +
        '</div>' +
        '<span class="jxad-label">广告</span>' +
        '<button class="jxad-close" aria-label="关闭广告">×</button>';
      container.appendChild(el);
      ad.el = el;
      el.addEventListener('click', function () { ad.open(); });
      el.querySelector('.jxad-close').addEventListener('click', function (e) {
        e.stopPropagation();
        track(data.token, 'close');
        ad.destroy();
        if (opts.onClose) opts.onClose();
      });
      ad._watchImpression(el);
      if (opts.onLoad) opts.onLoad(ad);
      return ad;
    }).catch(function (err) { fail(opts, err); });
  }

  /* 原生自渲染：只取数据，UI 由接入方绘制；曝光/点击需主动上报 */
  function loadNativeAd(opts) {
    opts = opts || {};
    var bad = needPlacement(opts);
    if (bad) return Promise.reject().catch(function () { fail(opts, bad); });
    return requestAd(opts.placementId, 'native', opts.scene).then(function (data) {
      var ad = new Ad(data, opts);
      var result = {
        title: ad.creative.title,
        desc: ad.creative.desc,
        imageUrl: ad.creative.imageUrl,
        landingUrl: ad.creative.landingUrl,
        house: !!data.house,
        campaignId: data.campaignId || null,
        reportImpression: function () { ad.reportImpression(); },
        reportClick: function () { ad.reportClick(); },
        open: function () { ad.open(); },
        bindClick: function (el) {
          if (el) el.addEventListener('click', function () { ad.open(); });
        },
      };
      if (opts.onLoad) opts.onLoad(result);
      return result;
    }).catch(function (err) { fail(opts, err); });
  }

  /* ---------------- 插屏 ---------------- */
  function loadInterstitial(opts) {
    opts = opts || {};
    var bad = needPlacement(opts);
    if (bad) return Promise.reject().catch(function () { fail(opts, bad); });
    injectStyle();
    return requestAd(opts.placementId, 'interstitial', opts.scene).then(function (data) {
      var ad = new Ad(data, opts);
      ad.show = function () {
        if (ad.destroyed || ad.el) return;
        var overlay = document.createElement('div');
        overlay.className = 'jxad jxad-overlay';
        overlay.innerHTML =
          '<div class="jxad-card">' +
            '<div class="jxad-card-img">' + ad._creativeImg('jxad-img', 56) + '</div>' +
            '<div class="jxad-card-body">' +
              '<div class="jxad-card-title">' + esc(ad.creative.title) + '</div>' +
              (ad.creative.desc ? '<div class="jxad-card-desc">' + esc(ad.creative.desc) + '</div>' : '') +
              '<span class="jxad-card-cta">查看详情</span>' +
            '</div>' +
            '<span class="jxad-label">广告</span>' +
            '<button class="jxad-close" aria-label="关闭广告">×</button>' +
          '</div>';
        document.body.appendChild(overlay);
        ad.el = overlay;
        ad.reportImpression();
        var card = overlay.querySelector('.jxad-card');
        card.addEventListener('click', function () { ad.open(); });
        overlay.querySelector('.jxad-close').addEventListener('click', function (e) {
          e.stopPropagation();
          track(data.token, 'close');
          ad.destroy();
          if (opts.onClose) opts.onClose();
        });
      };
      if (opts.onLoad) opts.onLoad(ad);
      return ad;
    }).catch(function (err) { fail(opts, err); });
  }

  /* ---------------- 激励视频 ---------------- */
  function loadRewarded(opts) {
    opts = opts || {};
    var bad = needPlacement(opts);
    if (bad) return Promise.reject().catch(function () { fail(opts, bad); });
    injectStyle();
    return requestAd(opts.placementId, 'rewarded', opts.scene).then(function (data) {
      var ad = new Ad(data, opts);
      var seconds = data.rewardSeconds || 5;
      ad.show = function () {
        if (ad.destroyed || ad.el) return;
        var full = document.createElement('div');
        full.className = 'jxad jxad-full';
        full.innerHTML =
          '<div class="jxad-progress" style="width:0%"></div>' +
          ad._creativeImg('jxad-full-img', 72) +
          '<div class="jxad-full-text">' +
            '<div class="jxad-full-title">' + esc(ad.creative.title) + '</div>' +
            (ad.creative.desc ? '<div class="jxad-full-desc">' + esc(ad.creative.desc) + '</div>' : '') +
          '</div>' +
          '<span class="jxad-count">' + seconds + ' 秒后可获得奖励</span>' +
          '<button class="jxad-skip">关闭</button>' +
          '<span class="jxad-label">广告</span>';
        document.body.appendChild(full);
        ad.el = full;
        ad.reportImpression();
        var progress = full.querySelector('.jxad-progress');
        var count = full.querySelector('.jxad-count');
        var skip = full.querySelector('.jxad-skip');
        var elapsed = 0;
        var completed = false;
        var timer = setInterval(function () {
          elapsed += 0.2;
          var pct = Math.min(100, elapsed / seconds * 100);
          progress.style.width = pct + '%';
          var remain = Math.max(0, Math.ceil(seconds - elapsed));
          if (remain > 0) {
            count.textContent = remain + ' 秒后可获得奖励';
          } else if (!completed) {
            completed = true;
            clearInterval(timer);
            count.textContent = '奖励已获得';
            skip.textContent = '关闭';
            track(data.token, 'reward');
            if (opts.onReward) opts.onReward();
          }
        }, 200);
        ad._timers.push(timer);
        full.addEventListener('click', function () { ad.open(); });
        skip.addEventListener('click', function (e) {
          e.stopPropagation();
          track(data.token, 'close');
          ad.destroy();
          if (opts.onClose) opts.onClose({ completed: completed });
        });
      };
      if (opts.onLoad) opts.onLoad(ad);
      return ad;
    }).catch(function (err) { fail(opts, err); });
  }

  /* ---------------- 开屏 ---------------- */
  function loadSplash(opts) {
    opts = opts || {};
    var bad = needPlacement(opts);
    if (bad) return Promise.reject().catch(function () { fail(opts, bad); });
    injectStyle();
    var duration = opts.duration || 3;
    return requestAd(opts.placementId, 'splash', opts.scene).then(function (data) {
      var ad = new Ad(data, opts);
      var full = document.createElement('div');
      full.className = 'jxad jxad-full';
      full.innerHTML =
        ad._creativeImg('jxad-full-img', 72) +
        '<div class="jxad-full-text">' +
          '<div class="jxad-full-title">' + esc(ad.creative.title) + '</div>' +
          (ad.creative.desc ? '<div class="jxad-full-desc">' + esc(ad.creative.desc) + '</div>' : '') +
        '</div>' +
        '<button class="jxad-skip">跳过 ' + duration + '</button>' +
        '<span class="jxad-label">广告</span>';
      document.body.appendChild(full);
      ad.el = full;
      ad.reportImpression();
      if (opts.onLoad) opts.onLoad(ad);
      var remain = duration;
      var skip = full.querySelector('.jxad-skip');
      var closed = false;
      function close() {
        if (closed) return;
        closed = true;
        track(data.token, 'close');
        ad.destroy();
        if (opts.onClose) opts.onClose();
      }
      var timer = setInterval(function () {
        remain -= 1;
        if (remain <= 0) { clearInterval(timer); close(); }
        else skip.textContent = '跳过 ' + remain;
      }, 1000);
      ad._timers.push(timer);
      skip.addEventListener('click', function (e) { e.stopPropagation(); close(); });
      full.addEventListener('click', function () { ad.open(); close(); });
      return ad;
    }).catch(function (err) { fail(opts, err); });
  }

  /* ---------------- 导出 ---------------- */
  global.JianXinAds = {
    version: VERSION,
    init: function (options) {
      options = options || {};
      if (options.apiBase) config.apiBase = options.apiBase;
      if (options.debug != null) config.debug = !!options.debug;
      log('init', VERSION, apiBase());
    },
    loadBanner: loadBanner,
    loadInterstitial: loadInterstitial,
    loadRewarded: loadRewarded,
    loadNative: loadNative,
    loadNativeAd: loadNativeAd,
    loadSplash: loadSplash,
  };
})(window);
