package com.novastream.tablet;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.*;
import android.content.*;
import android.net.Uri;
import java.net.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class MainActivity extends Activity {
    private static final int BG=Color.rgb(9,14,28), PANEL=Color.rgb(19,28,47), MUTED=Color.rgb(155,169,190), ACCENT=Color.rgb(83,145,255);
    private static final int DISCOVERY_PORT=38473;
    private SharedPreferences prefs;
    private LinearLayout root, nearbyList, savedList;
    private TextView scanSummary;
    private WebView web;
    private final ExecutorService executor=Executors.newSingleThreadExecutor();
    private final Map<String,JSONObject> discovered=new LinkedHashMap<>();
    private JSONArray saved=new JSONArray();
    private volatile boolean scanning=false;
    private Thread scanThread;

    @Override public void onCreate(Bundle state){
        super.onCreate(state);getWindow().setStatusBarColor(Color.BLACK);getWindow().setNavigationBarColor(Color.BLACK);
        prefs=getSharedPreferences("novastream",MODE_PRIVATE);loadSaved();showHome();
    }
    @Override protected void onResume(){super.onResume();startDiscovery();}
    @Override protected void onPause(){stopDiscovery();super.onPause();}
    private int dp(float v){return (int)(v*getResources().getDisplayMetrics().density+0.5f);}
    private GradientDrawable shape(int color,int radius,int stroke){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));if(stroke!=0)d.setStroke(dp(1),stroke);return d;}
    private TextView label(String s,int size,int color,boolean bold){TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);if(bold)t.setTypeface(Typeface.DEFAULT,Typeface.BOLD);return t;}
    private LinearLayout column(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);return l;}
    private LinearLayout row(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.HORIZONTAL);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
    private LinearLayout.LayoutParams lp(int w,int h){return new LinearLayout.LayoutParams(w<0?w:dp(w),h<0?h:dp(h));}
    private TextView action(String title,int color,Runnable run){TextView b=label(title,14,Color.WHITE,true);b.setGravity(Gravity.CENTER);b.setPadding(dp(14),dp(11),dp(14),dp(11));b.setBackground(shape(color,12,0));b.setOnClickListener(v->run.run());return b;}
    private void loadSaved(){try{saved=new JSONArray(prefs.getString("computers","[]"));}catch(Exception e){saved=new JSONArray();}}
    private void savePc(String name,String ip,String mac,String code){try{JSONArray next=new JSONArray();boolean found=false;for(int i=0;i<saved.length();i++){JSONObject old=saved.optJSONObject(i);if(old==null)continue;if(ip.equals(old.optString("ip"))){old.put("name",name);if(mac!=null&&!mac.isEmpty())old.put("mac",mac);old.put("code",code);found=true;}next.put(old);}if(!found){JSONObject pc=new JSONObject();pc.put("name",name);pc.put("ip",ip);pc.put("mac",mac==null?"":mac);pc.put("code",code);next.put(pc);}saved=next;prefs.edit().putString("computers",saved.toString()).apply();}catch(Exception ignored){}}
    private void showHome(){
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(BG);
        root=column();root.setPadding(dp(24),dp(24),dp(24),dp(30));scroll.addView(root);
        LinearLayout brand=row();TextView logo=label("N",25,Color.WHITE,true);logo.setGravity(Gravity.CENTER);logo.setBackground(shape(ACCENT,13,0));brand.addView(logo,lp(48,48));
        LinearLayout bt=column();bt.setPadding(dp(12),0,0,0);bt.addView(label("NOVASTREAM",21,Color.WHITE,true));bt.addView(label("PC REMOTE & GAME STREAMING",10,MUTED,true));brand.addView(bt);root.addView(brand);
        TextView title=label("주변 PC 찾기",25,Color.WHITE,true);LinearLayout.LayoutParams tp=lp(-2,-2);tp.topMargin=dp(30);root.addView(title,tp);
        scanSummary=label("같은 네트워크에서 백그라운드 실행 중인 NovaStream PC를 자동 검색합니다.",13,MUTED,false);LinearLayout.LayoutParams sp=lp(-1,-2);sp.topMargin=dp(7);root.addView(scanSummary,sp);
        nearbyList=column();LinearLayout.LayoutParams np=lp(-1,-2);np.topMargin=dp(17);root.addView(nearbyList,np);
        LinearLayout controls=row();TextView refresh=action("다시 검색",ACCENT,()->{discovered.clear();renderNearby();});controls.addView(refresh,lp(-2,46));
        TextView savedTitle=label("저장된 PC",20,Color.WHITE,true);LinearLayout.LayoutParams st=lp(-1,-2);st.topMargin=dp(28);root.addView(savedTitle,st);
        savedList=column();LinearLayout.LayoutParams slp=lp(-1,-2);slp.topMargin=dp(14);root.addView(savedList,slp);
        TextView note=label("PC와 태블릿이 같은 공유기에 연결되어 있어야 합니다. PC에는 NovaStream이 설치되어 있어야 하며 Windows 로그인 후 백그라운드에서 자동 실행됩니다.",11,MUTED,false);note.setLineSpacing(dp(3),1f);LinearLayout.LayoutParams nt=lp(-1,-2);nt.topMargin=dp(22);root.addView(note,nt);
        root.addView(controls,lp(-1,50));setContentView(scroll);renderNearby();renderSaved();
    }
    private void renderNearby(){
        if(nearbyList==null)return;nearbyList.removeAllViews();
        if(discovered.isEmpty()){LinearLayout empty=column();empty.setGravity(Gravity.CENTER);empty.setPadding(dp(18),dp(25),dp(18),dp(25));empty.setBackground(shape(PANEL,18,0));TextView icon=label("⌁",36,ACCENT,true);icon.setGravity(Gravity.CENTER);empty.addView(icon);TextView t=label("검색 중…",16,Color.WHITE,true);t.setGravity(Gravity.CENTER);LinearLayout.LayoutParams p=lp(-1,-2);p.topMargin=dp(8);empty.addView(t,p);TextView d=label("PC가 켜져 있고 NovaStream 백그라운드 서비스가 실행 중이면 여기에 자동으로 나타납니다.",12,MUTED,false);d.setGravity(Gravity.CENTER);LinearLayout.LayoutParams q=lp(-1,-2);q.topMargin=dp(5);empty.addView(d,q);nearbyList.addView(empty,lp(-1,-2));}
        else for(JSONObject pc:new ArrayList<>(discovered.values())){LinearLayout card=column();card.setPadding(dp(16),dp(15),dp(16),dp(15));card.setBackground(shape(PANEL,16,0));LinearLayout top=row();TextView icon=label("▣",23,ACCENT,true);icon.setGravity(Gravity.CENTER);top.addView(icon,lp(46,46));LinearLayout info=column();info.setPadding(dp(12),0,0,0);info.addView(label(pc.optString("name","NovaStream PC"),16,Color.WHITE,true));TextView ip=label(pc.optString("ip"),12,MUTED,false);LinearLayout.LayoutParams ipP=lp(-2,-2);ipP.topMargin=dp(4);info.addView(ip,ipP);top.addView(info,new LinearLayout.LayoutParams(0,dp(48),1));card.addView(top);TextView status=label("●  페어링 모드 활성화",11,0xff75d6ac,false);LinearLayout.LayoutParams ss=lp(-1,-2);ss.topMargin=dp(11);card.addView(status,ss);TextView connect=action("연결",ACCENT,()->pairToPc(pc));LinearLayout.LayoutParams cp=lp(-1,44);cp.topMargin=dp(12);card.addView(connect,cp);LinearLayout.LayoutParams cardP=lp(-1,-2);cardP.bottomMargin=dp(11);nearbyList.addView(card,cardP);}
        scanSummary.setText(discovered.size()+"대의 페어링 가능한 PC 발견 · 자동 검색 중");
    }
    private void renderSaved(){if(savedList==null)return;savedList.removeAllViews();if(saved.length()==0){TextView empty=label("아직 페어링한 PC가 없습니다.",12,MUTED,false);savedList.addView(empty);return;}for(int i=0;i<saved.length();i++){JSONObject pc=saved.optJSONObject(i);if(pc==null)continue;LinearLayout card=row();card.setPadding(dp(15),dp(13),dp(15),dp(13));card.setBackground(shape(PANEL,14,0));LinearLayout info=column();info.addView(label(pc.optString("name","내 PC"),15,Color.WHITE,true));info.addView(label(pc.optString("ip"),11,MUTED,false));card.addView(info,new LinearLayout.LayoutParams(0,dp(44),1));String mac=pc.optString("mac","");if(!mac.isEmpty()){TextView wake=action("깨우기",0xff263b5f,()->wakePc(pc));card.addView(wake,lp(-2,42));}card.addView(action("연결",ACCENT,()->pairToPc(pc)));LinearLayout.LayoutParams p=lp(-1,-2);p.bottomMargin=dp(9);savedList.addView(card,p);}}
    private void startDiscovery(){
        if(scanning)return;scanning=true;scanThread=new Thread(()->{
            DatagramSocket socket=null;
            try{socket=new DatagramSocket(null);socket.setReuseAddress(true);socket.bind(new InetSocketAddress(DISCOVERY_PORT));socket.setBroadcast(true);socket.setSoTimeout(1200);byte[] buffer=new byte[2048];
                while(scanning){try{DatagramPacket packet=new DatagramPacket(buffer,buffer.length);socket.receive(packet);String raw=new String(packet.getData(),packet.getOffset(),packet.getLength(),"UTF-8");JSONObject data=new JSONObject(raw);if(!"novastream".equals(data.optString("service"))||!data.optString("code").matches("(?i)[a-f0-9]{48}"))continue;String ip=packet.getAddress().getHostAddress();data.put("ip",ip);data.put("port",data.optInt("port",38472));String key=ip;runOnUiThread(()->{if(!scanning)return;discovered.put(key,data);renderNearby();});}catch(SocketTimeoutException ignored){}catch(Exception e){if(scanning)android.util.Log.w("NovaStream","Discovery packet",e);}}
            }catch(Exception e){runOnUiThread(()->{if(scanSummary!=null)scanSummary.setText("자동 검색을 시작할 수 없습니다: "+e.getMessage());});}
            finally{if(socket!=null)socket.close();}
        },"NovaStream-Discovery");scanThread.start();
    }
    private void stopDiscovery(){scanning=false;if(scanThread!=null){scanThread.interrupt();scanThread=null;}}
    private void pairToPc(JSONObject pc){
        String ip=pc.optString("ip"),code=pc.optString("code"),name=pc.optString("name","NovaStream PC");
        if(ip.isEmpty()||!code.matches("(?i)[a-f0-9]{48}")){Toast.makeText(this,"PC 연결 정보가 없거나 만료되었습니다. 주변 PC에서 한 번 다시 연결해 주세요.",Toast.LENGTH_LONG).show();return;}
        savePc(name,ip,pc.optString("mac",""),code);stopDiscovery();renderSaved();openReceiver(ip,code);
    }
    private void wakePc(JSONObject pc){String mac=pc.optString("mac","");if(!mac.matches("(?i)^([0-9a-f]{2}:){5}[0-9a-f]{2}$")){Toast.makeText(this,"이 PC의 유선 랜 MAC 주소를 확인할 수 없습니다.",Toast.LENGTH_SHORT).show();return;}executor.execute(()->{try{String[] parts=mac.split(":");byte[] raw=new byte[6];for(int i=0;i<6;i++)raw[i]=(byte)Integer.parseInt(parts[i],16);byte[] packet=new byte[102];for(int i=0;i<6;i++)packet[i]=(byte)0xff;for(int i=6;i<packet.length;i++)packet[i]=raw[(i-6)%6];try(DatagramSocket socket=new DatagramSocket()){socket.setBroadcast(true);socket.send(new DatagramPacket(packet,packet.length,InetAddress.getByName("255.255.255.255"),9));}runOnUiThread(()->Toast.makeText(this,"PC 깨우기 신호를 전송했습니다.",Toast.LENGTH_SHORT).show());}catch(Exception e){runOnUiThread(()->Toast.makeText(this,"깨우기 실패: "+e.getMessage(),Toast.LENGTH_SHORT).show());}});}
    private void openReceiver(String ip,String code){
        web=new WebView(this);web.setBackgroundColor(Color.BLACK);web.getSettings().setJavaScriptEnabled(true);web.getSettings().setDomStorageEnabled(true);web.getSettings().setMediaPlaybackRequiresUserGesture(false);web.setWebViewClient(new WebViewClient());setContentView(web);enterImmersive();web.loadUrl("http://"+ip+":38472/pc/receiver.html?room="+Uri.encode(code));
    }
    private void enterImmersive(){getWindow().getDecorView().setSystemUiVisibility(5894|1024|512|4096);}
    @Override public void onWindowFocusChanged(boolean hasFocus){super.onWindowFocusChanged(hasFocus);if(hasFocus&&web!=null)enterImmersive();}
    @Override public void onBackPressed(){if(web!=null){web.destroy();web=null;showHome();startDiscovery();}else super.onBackPressed();}
    @Override protected void onDestroy(){stopDiscovery();executor.shutdownNow();if(web!=null)web.destroy();super.onDestroy();}
}