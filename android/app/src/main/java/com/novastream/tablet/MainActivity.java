package com.novastream.tablet;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.view.View;
import android.view.Gravity;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.*;
import android.content.*;
import java.net.*;
import java.io.*;
import java.util.concurrent.*;

public class MainActivity extends Activity {
    private EditText ipInput, macInput;
    private TextView status;
    private LinearLayout home;
    private WebView web;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private android.content.SharedPreferences prefs;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().getDecorView().setSystemUiVisibility(5894 | 1024 | 512);
        prefs = getSharedPreferences("novastream", MODE_PRIVATE);
        showHome();
    }

    private TextView text(String value, int size) {
        TextView v = new TextView(this); v.setText(value); v.setTextColor(Color.WHITE); v.setTextSize(size); v.setPadding(8,12,8,12); return v;
    }
    private EditText field(String hint, String value) {
        EditText e = new EditText(this); e.setSingleLine(true); e.setHint(hint); e.setText(value); e.setTextColor(Color.WHITE); e.setHintTextColor(0xff9ca3af); e.setPadding(18,8,18,8); e.setBackgroundColor(0xff263247); return e;
    }
    private Button button(String label, Runnable action) {
        Button b = new Button(this); b.setText(label); b.setOnClickListener(v -> action.run()); return b;
    }
    private void showHome() {
        home = new LinearLayout(this); home.setOrientation(LinearLayout.VERTICAL); home.setGravity(Gravity.CENTER); home.setPadding(32,24,32,24); home.setBackgroundColor(0xff0b1020);
        TextView title=text("NOVASTREAM",30); title.setGravity(Gravity.CENTER); home.addView(title);
        TextView sub=text("ANDROID TABLET · PC STREAMING",13); sub.setGravity(Gravity.CENTER); home.addView(sub);
        ipInput=field("PC IP 주소 (예: 192.168.0.20)",prefs.getString("ip","")); home.addView(ipInput,new LinearLayout.LayoutParams(520,60));
        macInput=field("PC 유선 랜 MAC 주소 (예: AA:BB:CC:DD:EE:FF)",prefs.getString("mac","")); LinearLayout.LayoutParams mp=new LinearLayout.LayoutParams(520,60); mp.topMargin=12; home.addView(macInput,mp);
        home.addView(button("PC 등록 저장",this::savePc));
        home.addView(button("PC 깨우고 연결",this::wakeAndConnect));
        status=text("PC의 IP와 유선 랜 MAC 주소를 등록하세요.",15); status.setGravity(Gravity.CENTER); home.addView(status);
        setContentView(home);
    }
    private boolean validMac(String mac) { return mac.matches("(?i)^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$"); }
    private void savePc() {
        String ip=ipInput.getText().toString().trim(), mac=macInput.getText().toString().trim().replace('-',':');
        try { if (ip.isEmpty() || !validMac(mac)) throw new Exception(); InetAddress.getByName(ip); }
        catch(Exception e) { status.setText("IP 주소와 MAC 주소를 확인해 주세요."); return; }
        prefs.edit().putString("ip",ip).putString("mac",mac).apply(); status.setText("PC 정보가 이 태블릿에 저장되었습니다.");
    }
    private void wakeAndConnect() {
        savePc(); String ip=prefs.getString("ip",""), mac=prefs.getString("mac","");
        if(ip.isEmpty() || mac.isEmpty()) return;
        status.setText("PC 깨우기 신호 전송 중…");
        executor.execute(() -> {
            try {
                byte[] raw=new byte[6]; String[] parts=mac.split(":");
                for(int i=0;i<6;i++) raw[i]=(byte)Integer.parseInt(parts[i],16);
                byte[] packet=new byte[102]; for(int i=0;i<6;i++) packet[i]=(byte)0xff;
                for(int i=6;i<packet.length;i++) packet[i]=raw[(i-6)%6];
                try(DatagramSocket socket=new DatagramSocket()) {
                    socket.setBroadcast(true);
                    socket.send(new DatagramPacket(packet,packet.length,InetAddress.getByName("255.255.255.255"),9));
                }
                runOnUiThread(() -> status.setText("깨우기 신호 전송 완료. PC가 켜지기를 기다립니다…"));
                boolean ready=false;
                for(int i=0;i<90;i++) {
                    try(Socket socket=new Socket()) { socket.connect(new InetSocketAddress(ip,38472),1000); ready=true; break; }
                    catch(Exception ignored) { Thread.sleep(2000); }
                }
                final boolean connected=ready;
                runOnUiThread(() -> {
                    if(connected) openReceiver(ip);
                    else status.setText("PC에 연결되지 않았습니다. Wake-on-LAN 설정, IP/MAC, 전원 상태를 확인해 주세요.");
                });
            } catch(Exception e) { runOnUiThread(() -> status.setText("연결 오류: "+e.getMessage())); }
        });
    }
    private void openReceiver(String ip) {
        web=new WebView(this); web.getSettings().setJavaScriptEnabled(true); web.getSettings().setDomStorageEnabled(true); web.setWebViewClient(new WebViewClient());
        setContentView(web); web.loadUrl("http://"+ip+":38472/pc/receiver.html");
    }
    @Override public void onBackPressed() { if(web!=null && web.canGoBack()) web.goBack(); else showHome(); }
    @Override protected void onDestroy() { executor.shutdownNow(); if(web!=null) web.destroy(); super.onDestroy(); }
}
