package com.novastream.mobile;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.net.wifi.WifiManager;
import org.json.JSONObject;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private WebView web;
    private volatile boolean discovering = false;
    private DatagramSocket discoverySocket;
    private WifiManager.MulticastLock multicastLock;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(0xff080d19);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient());
        web.addJavascriptInterface(new NativeBridge(), "NovaAndroid");
        setContentView(web);
        hideSystemUi();
        web.loadUrl("file:///android_asset/receiver.html");
    }

    private void hideSystemUi() {
        getWindow().getDecorView().setSystemUiVisibility(
            android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY |
            android.view.View.SYSTEM_UI_FLAG_FULLSCREEN |
            android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION |
            android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN |
            android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION |
            android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    private class NativeBridge {
        @JavascriptInterface public void startDiscovery() {
            if (discovering) return;
            discovering = true;
            runOnUiThread(() -> {});
            new Thread(() -> {
                try {
                    WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                    multicastLock = wifi.createMulticastLock("NovaStreamDiscovery");
                    multicastLock.setReferenceCounted(false);
                    multicastLock.acquire();
                    discoverySocket = new DatagramSocket(null);
                    discoverySocket.setReuseAddress(true);
                    discoverySocket.bind(new InetSocketAddress(38473));
                    discoverySocket.setSoTimeout(1200);
                    byte[] buffer = new byte[2048];
                    while (discovering) {
                        try {
                            DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                            discoverySocket.receive(packet);
                            JSONObject data = new JSONObject(new String(packet.getData(), packet.getOffset(), packet.getLength(), StandardCharsets.UTF_8));
                            if (!"novastream".equals(data.optString("service"))) continue;
                            String ip = data.optString("ip");
                            int port = data.optInt("port", 38472);
                            String code = data.optString("code");
                            String name = data.optString("name", "NovaStream PC");
                            if (ip.isEmpty() || code.isEmpty()) continue;
                            JSONObject found = new JSONObject();
                            found.put("ip", ip); found.put("port", port); found.put("code", code); found.put("name", name);
                            String script = "window.onNovaDeviceFound && window.onNovaDeviceFound(" + JSONObject.quote(found.toString()) + ")";
                            runOnUiThread(() -> web.evaluateJavascript(script, null));
                        } catch (java.net.SocketTimeoutException ignored) {}
                    }
                } catch (Exception e) {
                    String msg = JSONObject.quote(e.getMessage() == null ? "검색을 시작할 수 없습니다." : e.getMessage());
                    runOnUiThread(() -> web.evaluateJavascript("window.onNovaDiscoveryError && window.onNovaDiscoveryError(" + msg + ")", null));
                } finally {
                    if (discoverySocket != null) discoverySocket.close();
                    if (multicastLock != null && multicastLock.isHeld()) multicastLock.release();
                    discovering = false;
                }
            }, "NovaStream-discovery").start();
        }

        @JavascriptInterface public String getAppVersion() { return "1.0.0"; }
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        discovering = false;
        if (discoverySocket != null) discoverySocket.close();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
