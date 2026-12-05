package com.danney.soloweekend;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.core.content.ContextCompat;
import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.*;
import com.facebook.react.uimanager.ViewManager;
import java.util.Collections;
import java.util.List;

/** Foreground system GPS/network fix; no Google Play Services or background service required. */
public class WeekendLocationPackage implements ReactPackage {
  @Override public List<NativeModule> createNativeModules(ReactApplicationContext context) {
    return Collections.singletonList(new WeekendLocationModule(context));
  }
  @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) {
    return Collections.emptyList();
  }

  static class WeekendLocationModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final LocationManager manager;
    private Promise pending;
    private final Runnable timeout = () -> fail("定位超时，请到信号较好的地方重试。");
    private final LocationListener listener = new LocationListener() {
      @Override public void onLocationChanged(Location location) { accept(location, 500); }
      @Override public void onProviderEnabled(String provider) {}
      @Override public void onProviderDisabled(String provider) {}
      @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    };
    WeekendLocationModule(ReactApplicationContext context) {
      super(context);
      manager = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
      context.addLifecycleEventListener(this);
    }
    @Override public String getName() { return "WeekendLocation"; }
    @ReactMethod public void getCurrentPosition(Promise promise) {
      handler.post(() -> {
        if (pending != null) { promise.reject("LOCATION_BUSY", "正在获取位置，请稍候。"); return; }
        pending = promise;
        if (getCurrentActivity() == null) { fail("请返回应用后重新定位。"); return; }
        if (ContextCompat.checkSelfPermission(getReactApplicationContext(), Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
          fail("请允许精确的前台位置权限。"); return;
        }
        if (manager == null) { fail("手机位置服务不可用。"); return; }
        try {
          String[] providers = { LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER };
          Location newest = null;
          for (String provider : providers) {
            if (!manager.isProviderEnabled(provider)) continue;
            Location candidate = manager.getLastKnownLocation(provider);
            if (candidate != null && usable(candidate, 500) &&
                (newest == null || candidate.getElapsedRealtimeNanos() > newest.getElapsedRealtimeNanos())) newest = candidate;
          }
          if (newest != null && accept(newest, 500)) return;
          boolean requested = false;
          for (String provider : providers) {
            if (!manager.isProviderEnabled(provider)) continue;
            manager.requestLocationUpdates(provider, 1000, 0, listener, Looper.getMainLooper());
            requested = true;
          }
          if (!requested) { fail("请打开手机的位置服务。"); return; }
          handler.postDelayed(timeout, 12000);
        } catch (SecurityException e) { fail("请允许精确的前台位置权限。"); }
          catch (Exception e) { fail("暂时无法获取位置，请重试。"); }
      });
    }
    private boolean usable(Location location, float maxAccuracy) {
      long ageMs = (SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos()) / 1000000;
      return ageMs >= 0 && ageMs <= 30000 && location.hasAccuracy() && location.getAccuracy() <= maxAccuracy;
    }
    private boolean accept(Location location, float maxAccuracy) {
      if (pending == null || !usable(location, maxAccuracy)) return false;
      WritableMap coords = Arguments.createMap();
      coords.putDouble("latitude", location.getLatitude());
      coords.putDouble("longitude", location.getLongitude());
      coords.putDouble("accuracy", location.getAccuracy());
      WritableMap result = Arguments.createMap();
      result.putMap("coords", coords);
      long ageMs = (SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos()) / 1000000;
      result.putDouble("timestamp", System.currentTimeMillis() - ageMs);
      Promise promise = pending;
      stop();
      promise.resolve(result);
      return true;
    }
    private void fail(String message) {
      Promise promise = pending;
      stop();
      if (promise != null) promise.reject("LOCATION_UNAVAILABLE", message);
    }
    private void stop() {
      pending = null;
      handler.removeCallbacks(timeout);
      if (manager != null) try { manager.removeUpdates(listener); } catch (SecurityException ignored) {}
    }
    @Override public void onHostResume() {}
    @Override public void onHostPause() { handler.post(() -> fail("定位已暂停，请返回应用后重试。")); }
    @Override public void onHostDestroy() { handler.post(() -> fail("定位已停止。")); }
    @Override public void invalidate() {
      getReactApplicationContext().removeLifecycleEventListener(this);
      handler.post(() -> fail("定位已停止。"));
      super.invalidate();
    }
  }
}
