package com.novastream.mobile;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.net.wifi.WifiManager;
import android.net.DhcpInfo;
import android.content.SharedPreferences;
import org.json.JSONObject;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private WebView web;
    private volatile boolean discovering = false;
    private DatagramSocket discoverySocket;
    private WifiManager.MulticastLock multicastLock;
    private SharedPreferences prefs;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("novastream-device", MODE_PRIVATE);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(0xff05080e);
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
            new Thread(() -> {
                try {
                    WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                    if (wifi != null) {
                        multicastLock = wifi.createMulticastLock("NovaStreamDiscovery");
                        multicastLock.setReferenceCounted(false);
                        multicastLock.acquire();
                    }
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
                            String ip = data.optString("ip", packet.getAddress().getHostAddress());
                            int port = data.optInt("port", 38472);
                            String code = data.optString("code");
                            String mac = data.optString("mac");
                            String name = data.optString("name", "NovaStream PC");
                            if (ip.isEmpty() || code.isEmpty()) continue;
                            JSONObject found = new JSONObject();
                            found.put("ip", ip); found.put("port", port); found.put("code", code);
                            found.put("mac", mac); found.put("name", name);
                            prefs.edit().putString("known_device", found.toString()).apply();
                            String script = "window.onNovaDeviceFound && window.onNovaDeviceFound(" + JSONObject.quote(found.toString()) + ")";
                            runOnUiThread(() -> web.evaluateJavascript(script, null));
                        } catch (java.net.SocketTimeoutException ignored) {}
                    }
                } catch (Exception e) {
                    String msg = JSONObject.quote(e.getMessage() == null ? "PC 자동 검색을 시작할 수 없습니다." : e.getMessage());
                    runOnUiThread(() -> web.evaluateJavascript("window.onNovaDiscoveryError && window.onNovaDiscoveryError(" + msg + ")", null));
                } finally {
                    if (discoverySocket != null) discoverySocket.close();
                    if (multicastLock != null && multicastLock.isHeld()) multicastLock.release();
                    discovering = false;
                }
            }, "NovaStream-discovery").start();
        }

        @JavascriptInterface public String getKnownDevice() {
            return prefs.getString("known_device", "");
        }

        @JavascriptInterface public boolean sendWakeOnLan(String mac) {
            try {
                String clean = mac == null ? "" : mac.replace("-", ":").trim();
                if (!clean.matches("(?i)^([0-9a-f]{2}:){5}[0-9a-f]{2}$"))
                    throw new IllegalArgumentException("저장된 PC MAC 주소가 올바르지 않습니다.");
                String[] parts = clean.split(":");
                byte[] address = new byte[6];
                for (int i = 0; i < 6; i++) address[i] = (byte) Integer.parseInt(parts[i], 16);
                byte[] packet = new byte[102];
                for (int i = 0; i < 6; i++) packet[i] = (byte) 0xff;
                for (int i = 0; i < 16; i++) System.arraycopy(address, 0, packet, 6 + i * 6, 6);

                DatagramSocket socket = new DatagramSocket();
                socket.setBroadcast(true);
                InetAddress global = InetAddress.getByName("255.255.255.255");
                for (int n = 0; n < 3; n++) socket.send(new DatagramPacket(packet, packet.length, global, 9));

                WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                if (wifi != null) {
                    DhcpInfo dhcp = wifi.getDhcpInfo();
                    if (dhcp != null && dhcp.ipAddress != 0 && dhcp.netmask != 0) {
                        int broadcast = (dhcp.ipAddress & dhcp.netmask) | ~dhcp.netmask;
                        byte[] bytes = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(broadcast).array();
                        InetAddress subnet = InetAddress.getByAddress(bytes);
                        for (int n = 0; n < 3; n++) socket.send(new DatagramPacket(packet, packet.length, subnet, 9));
                    }
                }
                socket.close();
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface public String getAppVersion() { return "2.0.0"; }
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