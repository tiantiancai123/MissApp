import React, { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { AMAP_JS_KEY } from '../lib/amapConfig';
import { _onWebMessage, _registerWebGeolocationView } from '../lib/amapWebGeolocation';
import { logDebug } from '../lib/debugLog';

function buildHtml(): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
</head>
<body>
<script>
  function send(obj) {
    try {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify(obj));
      }
    } catch (e) {}
  }

  window._readySent = false;
  function markReady(reason) {
    if (window._readySent) return;
    window._readySent = true;
    send({ type: 'ready', reason: reason });
  }

  // 1. script 加载完成后高德会回调 _amapLoaded
  window._amapLoaded = function() { markReady('callback'); };

  // 2. 兜底：每 300ms 轮询一次 AMap 是否已定义，最多 20s
  (function pollAMap() {
    var tries = 0;
    var timer = setInterval(function() {
      tries++;
      if (typeof window.AMap !== 'undefined') {
        clearInterval(timer);
        markReady('poll');
      } else if (tries > 66) {
        clearInterval(timer);
        send({ type: 'log', msg: 'AMap SDK not available after 20s' });
      }
    }, 300);
  })();

  // 3. WebView 内任何未捕获错误都回传到 RN
  window.onerror = function(msg, url, line, col, err) {
    send({ type: 'log', msg: 'js-err: ' + msg + ' @' + url + ':' + line });
  };

  // 4. 网络可达性探测：能不能 fetch 到 webapi.amap.com 的资源
  //    如果这步都失败，说明 WebView 网络/证书出问题，与 SDK 本身无关
  setTimeout(function() {
    try {
      fetch('https://webapi.amap.com/maps?v=1.4.15&key=${AMAP_JS_KEY}', { method: 'GET' })
        .then(function(r) {
          send({ type: 'log', msg: 'fetch-probe ok status=' + r.status });
          return r.text();
        })
        .then(function(t) {
          send({ type: 'log', msg: 'fetch-probe body-len=' + (t ? t.length : 0) + ' head=' + (t ? t.slice(0, 80).replace(/\\n/g, ' ') : '') });
        })
        .catch(function(e) {
          send({ type: 'log', msg: 'fetch-probe ERR ' + (e && e.message ? e.message : String(e)) });
        });
    } catch (e) {
      send({ type: 'log', msg: 'fetch-probe ex ' + String(e) });
    }
  }, 500);

  // 挂在全局 window 上，供 injectJavaScript 调用
  window.doGeolocate = function() {
    try {
      if (typeof AMap === 'undefined') {
        send({ type: 'result', error: 'AMap SDK not loaded' });
        return;
      }
      function onGetPos(status, result) {
        try {
          if (status === 'complete' && result && result.position) {
            send({
              type: 'result',
              lat: result.position.lat,
              lng: result.position.lng,
              accuracy: result.accuracy,
              source: result.location_type || 'amap',
            });
          } else {
            var msg = (result && (result.message || result.info)) || 'locate failed';
            send({ type: 'result', error: String(msg) });
          }
        } catch (e) {
          send({ type: 'result', error: 'onGetPos ex: ' + String(e) });
        }
      }
      if (!window._geolocation) {
        AMap.plugin('AMap.Geolocation', function() {
          try {
            window._geolocation = new AMap.Geolocation({
              enableHighAccuracy: true,
              timeout: 10000,
              // 依次尝试：浏览器原生 GPS → 高德 WiFi/基站 → IP 兜底
              noIpLocate: 0,
              noGeoLocation: 0,
              GeoLocationFirst: true,
              showButton: false,
            });
            window._geolocation.getCurrentPosition(onGetPos);
          } catch (e) {
            send({ type: 'result', error: 'plugin init ex: ' + String(e) });
          }
        });
      } else {
        window._geolocation.getCurrentPosition(onGetPos);
      }
    } catch (e) {
      send({ type: 'result', error: 'doGeolocate ex: ' + String(e) });
    }
  };
</script>
<!--
  使用 v=1.4.15（老版兼容版）：
  - 高德 v2.0 SDK 从 2021/12 起强制要求 securityJsCode 安全密钥，否则可能"无声卡死"
  - v1.4.15 不需要安全密钥，AMap.Geolocation 插件功能与 v2 完全一致
-->
<script
  src="https://webapi.amap.com/maps?v=1.4.15&key=${AMAP_JS_KEY}&plugin=AMap.Geolocation&callback=_amapLoaded"
  onerror="(function(){try{window.ReactNativeWebView.postMessage(JSON.stringify({type:'log',msg:'script-onerror: webapi.amap.com'}));}catch(e){}})()"
></script>
</body>
</html>`;
}

export function AmapGeolocationWebView() {
  const ref = useRef<WebView>(null);

  useEffect(() => {
    _registerWebGeolocationView(ref.current);
    return () => _registerWebGeolocationView(null);
  }, []);

  // 关键：用一个 absolute 1×1 的 View 包住 WebView。
  // 直接给 WebView 设 position:absolute 在某些情况下不生效（取决于父布局），
  // 用 View 包一层最稳——View 自己 absolute 1×1 透明、不响应触摸，
  // WebView 在其内部 flex:1 就只占 1×1。完全不影响外部布局。
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1, opacity: 0, overflow: 'hidden' }}
    >
      <WebView
        ref={ref}
        source={{ html: buildHtml(), baseUrl: 'https://webapi.amap.com' }}
        onLoadStart={() => logDebug('amap:web:load-start')}
        onLoadEnd={() => logDebug('amap:web:load-end')}
        onMessage={(e) => {
          try {
            const data = JSON.parse(e.nativeEvent.data);
            if (data?.type === 'log') {
              logDebug('amap:web:js', data.msg);
              return;
            }
            _onWebMessage(data);
          } catch {}
        }}
        onError={(e) => logDebug('amap:web:view-err', {
          code: e.nativeEvent?.code,
          desc: e.nativeEvent?.description,
        })}
        onHttpError={(e) => logDebug('amap:web:http-err', {
          status: e.nativeEvent?.statusCode,
          url: e.nativeEvent?.url,
        })}
        style={{ flex: 1, backgroundColor: 'transparent' }}
        javaScriptEnabled
        domStorageEnabled
        geolocationEnabled
        originWhitelist={['*']}
        mixedContentMode="always"
        setSupportMultipleWindows={false}
        thirdPartyCookiesEnabled={false}
      />
    </View>
  );
}
