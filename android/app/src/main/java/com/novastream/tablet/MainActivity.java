package com.novastream.tablet;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.*;
import android.content.*;
import android.net.Uri;
import java.net.*;
import java.io.*;
import java.util.concurrent.*;
import org.json.*;

public class MainActivity extends Activity {
    private static final int BG = Color.rgb(9, 14, 28);
    private static final int PANEL = Color.rgb(19, 28, 47);
    private static final int MUTED = Color.rgb(155, 169, 190);
    private static final int ACCENT = Color.rgb(83, 145, 255);
    private static final String PREFS = "novastream";
    private SharedPreferences prefs;
    private LinearLayout root, list;
    private TextView summary;
    private WebView web;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private JSONArray computers = new JSONArray();

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        getWindow().getDecorView().setSystemUiVisibility(0);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        loadComputers();
        showHome();
    }

    private int dp(float value) { return (int)(value * getResources().getDisplayMetrics().density + 0.5f); }
    private GradientDrawable shape(int color, int radius, int strokeColor) {
        GradientDrawable d = new GradientDrawable(); d.setColor(color); d.setCornerRadius(dp(radius));
        if (strokeColor != 0) d.setStroke(dp(1), strokeColor);
        return d;
    }
    private TextView label(String value, int size, int color, boolean bold) {
        TextView v = new TextView(this); v.setText(value); v.setTextSize(size); v.setTextColor(color);
        if (bold) v.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return v;
    }
    private LinearLayout column() { LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); return l; }
    private LinearLayout row() { LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.HORIZONTAL); l.setGravity(Gravity.CENTER_VERTICAL); return l; }
    private LinearLayout.LayoutParams lp(int w, int h) { return new LinearLayout.LayoutParams(w < 0 ? w : dp(w), h < 0 ? h : dp(h)); }
    private TextView action(String title, int color, Runnable run) {
        TextView b = label(title, 14, Color.WHITE, true); b.setGravity(Gravity.CENTER); b.setPadding(dp(14), dp(11), dp(14), dp(11));
        b.setBackground(shape(color, 12, 0)); b.setOnClickListener(v -> run.run()); return b;
    }
    private void loadComputers() {
        String raw = prefs.getString("computers", null);
        if (raw != null) {
            try { computers = new JSONArray(raw); } catch (Exception ignored) { computers = new JSONArray(); }
        }
        if (computers.length() == 0) {
            String ip = prefs.getString("ip", ""), mac = prefs.getString("mac", "");
            if (!ip.isEmpty() && !mac.isEmpty()) {
                JSONObject old = new JSONObject();
                try { old.put("name", "내 PC"); old.put("ip", ip); old.put("mac", mac); computers.put(old); }
                catch (Exception ignored) {}
                persist();
            }
        }
    }
    private void persist() {
        prefs.edit().putString("computers", computers.toString()).apply();
        if (computers.length() > 0) {
            JSONObject first = computers.optJSONObject(0);
            if (first != null) prefs.edit().putString("ip", first.optString("ip")).putString("mac", first.optString("mac")).apply();
        }
    }
    private void showHome() {
        ScrollView scroll = new ScrollView(this); scroll.setFillViewport(true); scroll.setBackgroundColor(BG);
        root = column(); root.setPadding(dp(26), dp(24), dp(26), dp(28)); scroll.addView(root);
        LinearLayout brand = row();
        TextView logo = label("N", 25, Color.WHITE, true); logo.setGravity(Gravity.CENTER); logo.setBackground(shape(ACCENT, 13, 0));
        brand.addView(logo, lp(48,48));
        LinearLayout brandText = column(); brandText.setPadding(dp(12),0,0,0);
        brandText.addView(label("NOVASTREAM", 21, Color.WHITE, true));
        brandText.addView(label("PC REMOTE & GAME STREAMING", 10, MUTED, true));
        brand.addView(brandText); root.addView(brand);
        TextView heading = label("내 PC", 25, Color.WHITE, true); LinearLayout.LayoutParams hp=lp(-2,-2); hp.topMargin=dp(30); root.addView(heading,hp);
        summary = label("", 13, MUTED, false); LinearLayout.LayoutParams sp=lp(-2,-2); sp.topMargin=dp(5); root.addView(summary,sp);
        list = column(); LinearLayout.LayoutParams listp=lp(-1,-2); listp.topMargin=dp(18); root.addView(list,listp);
        LinearLayout buttons = row(); buttons.setGravity(Gravity.CENTER_VERTICAL);
        TextView add = action("+  PC 등록", ACCENT, () -> showEditor(-1));
        buttons.addView(add, lp(-2,48));
        TextView refresh = action("새로고침", PANEL, () -> { loadComputers(); renderComputers(); });
        LinearLayout.LayoutParams rp=lp(-2,48); rp.leftMargin=dp(10); buttons.addView(refresh,rp);
        LinearLayout.LayoutParams bp=lp(-1,52); bp.topMargin=dp(18); root.addView(buttons,bp);
        TextView note = label("PC가 절전 상태일 때는 Wake-on-LAN이 지원되도록 BIOS와 랜카드 설정이 필요합니다.", 11, MUTED, false);
        note.setLineSpacing(dp(3),1f); LinearLayout.LayoutParams np=lp(-1,-2); np.topMargin=dp(22); root.addView(note,np);
        setContentView(scroll);
        renderComputers();
    }
    private void renderComputers() {
        if (list == null) return;
        list.removeAllViews();
        summary.setText(computers.length() + "대의 PC가 저장되어 있습니다.");
        if (computers.length() == 0) {
            LinearLayout empty=column(); empty.setGravity(Gravity.CENTER); empty.setPadding(dp(18),dp(28),dp(18),dp(28)); empty.setBackground(shape(PANEL,18,0));
            TextView icon=label("▣",38,ACCENT,true); icon.setGravity(Gravity.CENTER); empty.addView(icon);
            TextView title=label("등록된 PC가 없습니다",17,Color.WHITE,true); title.setGravity(Gravity.CENTER); LinearLayout.LayoutParams tp=lp(-1,-2); tp.topMargin=dp(10); empty.addView(title,tp);
            TextView desc=label("PC의 IP와 유선 랜 MAC 주소를 등록해 주세요.",12,MUTED,false); desc.setGravity(Gravity.CENTER); LinearLayout.LayoutParams dp1=lp(-1,-2); dp1.topMargin=dp(6); empty.addView(desc,dp1);
            list.addView(empty,lp(-1,-2)); return;
        }
        for (int i=0;i<computers.length();i++) {
            final int index=i; JSONObject pc=computers.optJSONObject(i); if(pc==null) continue;
            LinearLayout card=column(); card.setPadding(dp(18),dp(17),dp(18),dp(16)); card.setBackground(shape(PANEL,18,0));
            LinearLayout top=row();
            TextView icon=label("▣",24,ACCENT,true); icon.setGravity(Gravity.CENTER); icon.setBackground(shape(0xff263b5f,14,0)); top.addView(icon,lp(50,50));
            LinearLayout details=column(); details.setPadding(dp(12),0,0,0);
            details.addView(label(pc.optString("name","내 PC"),17,Color.WHITE,true));
            TextView ip=label(pc.optString("ip"),12,MUTED,false); LinearLayout.LayoutParams ipP=lp(-2,-2); ipP.topMargin=dp(4); details.addView(ip,ipP);
            top.addView(details,new LinearLayout.LayoutParams(0,dp(54),1));
            TextView menu=label("⋮",25,MUTED,true); menu.setGravity(Gravity.CENTER); menu.setOnClickListener(v -> showManage(index)); top.addView(menu,lp(42,48));
            card.addView(top);
            TextView state=label("●  저장됨 · 연결 대기",11,0xff91a4c2,false); LinearLayout.LayoutParams st=lp(-1,-2); st.topMargin=dp(12); card.addView(state,st);
            LinearLayout actions=row(); LinearLayout.LayoutParams ap=lp(-1,44); ap.topMargin=dp(13);
            TextView connect=action("연결",ACCENT,() -> connectPc(index,state));
            actions.addView(connect,new LinearLayout.LayoutParams(0,dp(44),1));
            TextView wake=action("PC 깨우기",0xff263b5f,() -> wakePc(index,state));
            LinearLayout.LayoutParams wp=new LinearLayout.LayoutParams(0,dp(44),1); wp.leftMargin=dp(9); actions.addView(wake,wp);
            card.addView(actions,ap);
            LinearLayout.LayoutParams dpair=lp(-1,42); dpair.topMargin=dp(8);
            TextView pair=action("페어링 모드 검색",0xff344b70,() -> discoverPairing(index,state));
            card.addView(pair,dpair);
            LinearLayout.LayoutParams cp=lp(-1,-2); cp.bottomMargin=dp(13); list.addView(card,cp);
        }
    }
    private void showManage(int index) {
        JSONObject pc=computers.optJSONObject(index); if(pc==null)return;
        new AlertDialog.Builder(this).setTitle(pc.optString("name","PC"))
            .setItems(new String[]{"PC 정보 수정","PC 삭제"},(dialog,which)->{
                if(which==0) showEditor(index);
                else new AlertDialog.Builder(this).setTitle("PC 삭제").setMessage("이 PC 등록 정보를 삭제할까요?")
                    .setNegativeButton("취소",null).setPositiveButton("삭제",(d,w)->{ computers.remove(index); persist(); renderComputers(); }).show();
            }).show();
    }
    private void showEditor(int index) {
        JSONObject old=index>=0?computers.optJSONObject(index):null;
        LinearLayout form=column(); form.setPadding(dp(4),dp(8),dp(4),dp(2));
        EditText name=edit("PC 이름",old==null?"내 PC":old.optString("name"));
        EditText ip=edit("PC IP 주소",old==null?"":old.optString("ip"));
        EditText mac=edit("유선 랜 MAC 주소",old==null?"":old.optString("mac"));
        form.addView(name,lp(-1,52)); LinearLayout.LayoutParams p=lp(-1,52);p.topMargin=dp(9);form.addView(ip,p); LinearLayout.LayoutParams m=lp(-1,52);m.topMargin=dp(9);form.addView(mac,m);
        new AlertDialog.Builder(this).setTitle(index>=0?"PC 정보 수정":"새 PC 등록").setView(form)
            .setNegativeButton("취소",null).setPositiveButton("저장",(d,w)->{
                String n=name.getText().toString().trim(), a=ip.getText().toString().trim(), b=mac.getText().toString().trim().replace('-',':').toUpperCase();
                if(n.isEmpty()) n="내 PC";
                if(a.isEmpty() || !validMac(b)) { toast("IP 주소와 MAC 주소를 확인해 주세요."); return; }
                try { InetAddress.getByName(a); } catch(Exception e) { toast("올바른 IP 주소를 입력해 주세요."); return; }
                JSONObject item=new JSONObject();
                try { item.put("name",n); item.put("ip",a); item.put("mac",b); if(index>=0) computers.put(index,item); else computers.put(item); }
                catch(Exception ignored) {}
                persist(); renderComputers(); toast("PC 정보가 저장되었습니다.");
            }).show();
    }
    private EditText edit(String hint,String value) {
        EditText e=new EditText(this); e.setSingleLine(true); e.setText(value); e.setHint(hint); e.setTextColor(Color.WHITE); e.setHintTextColor(MUTED);
        e.setPadding(dp(13),0,dp(13),0); e.setBackground(shape(0xff202d45,10,0xff34445f)); return e;
    }
    private boolean validMac(String mac) { return mac.matches("(?i)^([0-9a-f]{2}:){5}[0-9a-f]{2}$"); }
    private void wakePc(int index,TextView state) {
        JSONObject pc=computers.optJSONObject(index); if(pc==null)return;
        String mac=pc.optString("mac");
        state.setText("●  PC 깨우기 신호 전송 중…");
        executor.execute(()->{
            try {
                byte[] raw=new byte[6]; String[] parts=mac.split(":");
                for(int i=0;i<6;i++)raw[i]=(byte)Integer.parseInt(parts[i],16);
                byte[] packet=new byte[102]; for(int i=0;i<6;i++)packet[i]=(byte)0xff;
                for(int i=6;i<packet.length;i++)packet[i]=raw[(i-6)%6];
                try(DatagramSocket socket=new DatagramSocket()) {
                    socket.setBroadcast(true);
                    socket.send(new DatagramPacket(packet,packet.length,InetAddress.getByName("255.255.255.255"),9));
                }
                runOnUiThread(()->state.setText("●  깨우기 신호 전송 완료"));
            } catch(Exception e) { runOnUiThread(()->state.setText("●  깨우기 전송 실패: "+e.getMessage())); }
        });
    }
    private void connectPc(int index,TextView state) {
        JSONObject pc=computers.optJSONObject(index); if(pc==null)return;
        String ip=pc.optString("ip");
        state.setText("●  PC 연결 확인 중…");
        executor.execute(()->{
            boolean ready=false; String error="";
            try {
                HttpURLConnection c=(HttpURLConnection)new URL("http://"+ip+":38472/health").openConnection();
                c.setConnectTimeout(2500); c.setReadTimeout(2500); c.setRequestMethod("GET");
                ready=c.getResponseCode()==200; c.disconnect();
            } catch(Exception e) { error=e.getMessage(); }
            final boolean ok=ready; final String why=error;
            runOnUiThread(()->{
                if(ok) openReceiver(ip);
                else state.setText("●  PC 서버에 연결할 수 없습니다"+(why.isEmpty()?"":" · "+why));
            });
        });
    }
    private void discoverPairing(int index, TextView state) {
        JSONObject pc=computers.optJSONObject(index); if(pc==null)return;
        String ip=pc.optString("ip"); state.setText("●  PC 페어링 모드 검색 중…");
        executor.execute(()->{
            long deadline=System.currentTimeMillis()+30000; String code=null; String error="";
            while(System.currentTimeMillis()<deadline && code==null) {
                HttpURLConnection c=null;
                try {
                    c=(HttpURLConnection)new URL("http://"+ip+":38472/api/pairing").openConnection();
                    c.setConnectTimeout(1800); c.setReadTimeout(1800);
                    if(c.getResponseCode()==200) { StringBuilder body=new StringBuilder(); try(BufferedReader reader=new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) { String line; while((line=reader.readLine())!=null) body.append(line); } JSONObject data=new JSONObject(body.toString()); if(data.optBoolean("active")) code=data.optString("code",null); }
                } catch(Exception e) { error=e.getMessage(); }
                finally { if(c!=null)c.disconnect(); }
                if(code==null) try { Thread.sleep(1000); } catch(InterruptedException e) { Thread.currentThread().interrupt(); break; }
            }
            final String found=code, why=error;
            runOnUiThread(()->{ if(found!=null && found.matches("[0-9]{6}")) openReceiver(ip,found); else state.setText("●  페어링 모드를 찾지 못했습니다. PC에서 페어링 모드를 켜 주세요."+(why.isEmpty()?"":" · "+why)); });
        });
    }
    private void openReceiver(String ip) { openReceiver(ip, "NOVA2026"); }
    private void openReceiver(String ip, String code) {
        web=new WebView(this); web.setBackgroundColor(Color.BLACK);
        web.getSettings().setJavaScriptEnabled(true); web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient());
        setContentView(web); web.loadUrl("http://"+ip+":38472/pc/receiver.html?room="+Uri.encode(code));
    }
    private void toast(String message) { Toast.makeText(this,message,Toast.LENGTH_SHORT).show(); }
    @Override public void onBackPressed() { if(web!=null) { web.destroy(); web=null; showHome(); } else super.onBackPressed(); }
    @Override protected void onDestroy() { executor.shutdownNow(); if(web!=null)web.destroy(); super.onDestroy(); }
}
