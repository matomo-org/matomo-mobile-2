package org.piwik.mobile2.dashboard;

import android.app.*;
import android.appwidget.AppWidgetManager;
import android.content.*;
import android.content.res.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.os.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import android.window.OnBackInvokedDispatcher;
import com.google.android.material.bottomnavigation.BottomNavigationView;
import java.util.function.IntConsumer;
import com.google.android.material.button.MaterialButton;
import com.google.android.material.card.MaterialCardView;
import com.google.android.material.navigation.NavigationBarView;
import com.google.android.material.progressindicator.LinearProgressIndicator;
import org.json.*;
import org.piwik.mobile2.R;
import org.piwik.mobile2.widgets.Live;
import org.piwik.mobile2.widgets.Visits;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.*;

final class Dashboard {
    static final Locale LOCALE=Locale.forLanguageTag("pt-BR");
    static final int FILL=-1, WRAP=-2;
    static final String[] PERIODS={"today","yesterday","last7","last30"};
    static final String[] LABELS={"Hoje","Ontem","Últimos 7 dias","Últimos 30 dias"};
    static final String[] TABS={"Início","Ao vivo","Relatórios","Mais"};
    static final int[] ICONS={R.drawable.mr_house,R.drawable.mr_radio,R.drawable.mr_chartcolumn,R.drawable.mr_ellipsis};
    final String key,site;
    final Activity host;
    final SharedPreferences prefs;
    static final int[] INTERVALS={5,10,15,30,45,60,90,120};
    static final String[] STARTS={"home","live","reports","visits"};
    static final String[] DESTINATIONS={"Visão geral","Visitantes em tempo real","Relatórios","Registro de visitantes"};
    int seconds;
    String start;
    Context context;
    Dialog window;
    AlertDialog popup;
    LinearLayout body,top;
    JSONObject report;
    String query="";
    ScrollView scroller;
    String collapseTarget;
    BottomNavigationView nav;
    int tab,ink,muted,line,accent,surface,base,card,positive;
    String period;
    boolean dark,loading=true,failed;
    JSONObject data, liveData;
    long updated, liveUpdated;

    Dashboard(Activity host,JSONObject state) {
        this.host=host;
        key=state.optString("key");
        site=state.optString("site");
        report=state.optJSONObject("detail");
        visitorState=state.optJSONObject("visits");
        readSettings(state);
        period=state.optString("period","last7");
        tab=Math.max(0,Math.min(3,state.optInt("tab")));
        prefs=host.getSharedPreferences("matomo.appearance",Context.MODE_PRIVATE);
    }
    void request(String action,String value) { ReportsReceiver.dispatch(key,tab,action,value); }
    void readSettings(JSONObject state) {
        seconds=state.optInt("seconds",60);
        start=state.optString("start","home");
    }
    LinearLayout catalogPanel;
    void receive(String action,JSONObject payload) {
        if("close".equals(action)) { dismiss(); return; }
        if("visitorMask".equals(action)) { maskVisitor(); return; }
        if("visitorState".equals(action)) { receiveVisitors(payload.optJSONObject("visits")); return; }
        if("detail".equals(action)) {
            if(popup!=null) popup.dismiss();
            JSONObject next=payload.optJSONObject("detail");
            boolean reset=report==null || next==null || !next.optString("title").equals(report.optString("title"));
            if(reset) query="";
            if(reset) {
                graphCache.evictAll();
                if(viewer!=null) { viewer.dialog.dismiss(); viewer=null; }
            }
            report=next;
            if(viewer!=null) viewer.update();
            draw(reset);
            return;
        }
        if("catalogResult".equals(action)) {
            if(catalogPanel!=null) renderCatalog(payload.optJSONArray("items"));
            return;
        }
        if("settings".equals(action)) {
            readSettings(payload);
            if(tab==3) draw(false);
            return;
        }
        if("liveResult".equals(action)) {
            if(!period.equals(payload.optString("period"))) return;
            liveData=payload.optJSONObject("data");
            liveUpdated=liveData==null?0:System.currentTimeMillis();
            if(tab==1) draw(false);
            return;
        }
        if("sites".equals(action)) { sites(payload.optJSONArray("sites"),payload.optInt("selected",-1)); return; }
        if("loading".equals(action)) {
            String next=payload.optString("period");
            if(!next.equals(period)) data=null;
            period=next;loading=true;failed=false;
        } else if("result".equals(action) && period.equals(payload.optString("period"))) {
            loading=false;
            failed=payload.optBoolean("error") || payload.optJSONObject("data")==null;
            data=payload.optJSONObject("data");
            liveData=failed?null:data.optJSONObject("live");
            if(!failed) updated=liveUpdated=System.currentTimeMillis();
        } else return;
        if(report==null) draw(false);
    }
    void dismiss() {
        host.unregisterActivityLifecycleCallbacks(privacyLifecycle);
        if(viewer!=null) viewer.dialog.dismiss();
        graphCache.evictAll();
        if(popup!=null) popup.dismiss();
        if(window!=null) window.dismiss();
        visitorState=report=data=liveData=null;
    }
    void show() {
        host.registerActivityLifecycleCallbacks(privacyLifecycle);
        setup();
        request("ready","");
    }
    private void setup() {
        String mode=prefs.getString("mode","system");
        Configuration config=new Configuration(host.getResources().getConfiguration());
        dark="dark".equals(mode) || ("system".equals(mode) && config.isNightModeActive());
        config.uiMode=(config.uiMode & ~Configuration.UI_MODE_NIGHT_MASK) |
            (dark?Configuration.UI_MODE_NIGHT_YES:Configuration.UI_MODE_NIGHT_NO);
        ink=dark?0xfff4f6ff:0xff0e1328;
        muted=dark?0xffbcc8db:0xff506077;
        line=dark?0xff303d52:0xffdce6eb;
        accent=dark?0xff67e9e5:0xff006b70;
        positive=dark?0xff61e4b3:0xff006442;
        surface=dark?0xff202b40:0xfff1f6fa;
        base=dark?0xff12192b:0xfffcfdff;
        card=dark?0xff1c3040:0xffedfafa;
        context=new ContextThemeWrapper(host,R.style.ReportsSurface);
        ((ContextThemeWrapper)context).applyOverrideConfiguration(config);
        window=new Dialog(context,R.style.ReportsSurface) {
            @Override public void onWindowFocusChanged(boolean focused) {
                super.onWindowFocusChanged(focused);
                if(this==window) request("focus",focused?"yes":"no");
            }
        };
        window.setOwnerActivity(host);
        window.setCanceledOnTouchOutside(false);
        window.setCancelable(false);
        Window w=window.getWindow();
        w.setBackgroundDrawable(new ColorDrawable(base));
        w.setStatusBarColor(base);
        w.setNavigationBarColor(surface);
        w.setFlags(WindowManager.LayoutParams.FLAG_SECURE,WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout root=vertical();
        root.setBackgroundColor(base);
        w.setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((v,insets)->{
            Insets area=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(area.left,area.top,area.right,area.bottom);
            return WindowInsets.CONSUMED;
        });
        top=horizontal();
        top.setPadding(dp(18),dp(6),dp(18),0);
        MaterialButton selector=button(site,R.drawable.mr_globe,0x00000000,ink,()->request("sites",""));
        selector.setStrokeColor(ColorStateList.valueOf(0xff01b4b8));
        selector.setStrokeWidth(dp(1));
        selector.setIconTint(ColorStateList.valueOf(accent));
        selector.setEllipsize(TextUtils.TruncateAt.END);
        selector.setMaxWidth(Math.max(dp(150),host.getResources().getDisplayMetrics().widthPixels-dp(105)));
        selector.setContentDescription("Selecionar site: "+site);
        top.addView(selector);
        top.addView(new Space(context),weight(1));
        MaterialButton options=button("",R.drawable.mr_settings2,surface,ink,this::filters);
        options.setContentDescription("Filtros e atualização");
        options.setIconPadding(0);
        options.setPadding(dp(13),0,dp(13),0);
        options.setCornerRadius(dp(24));
        top.addView(options,dp(48),dp(48));
        root.addView(top,FILL,WRAP);
        scroller=new ScrollView(context);
        scroller.setFillViewport(true);
        body=vertical();
        body.setPadding(dp(20),dp(8),dp(20),dp(24));
        body.setClipChildren(false);
        scroller.addView(body,FILL,WRAP);
        root.addView(scroller,new LinearLayout.LayoutParams(FILL,0,1));
        nav=new BottomNavigationView(context);
        nav.setBackgroundColor(surface);
        nav.setLabelVisibilityMode(NavigationBarView.LABEL_VISIBILITY_LABELED);
        nav.setItemHorizontalTranslationEnabled(false);
        nav.setItemActiveIndicatorEnabled(true);
        nav.setItemActiveIndicatorWidth(dp(64));
        nav.setItemActiveIndicatorHeight(dp(32));
        nav.setItemActiveIndicatorColor(ColorStateList.valueOf(dark?0xff0e414c:0xffc3f3f0));
        ColorStateList tint=new ColorStateList(new int[][]{{android.R.attr.state_checked},{}},new int[]{accent,ink});
        nav.setItemIconTintList(tint);
        nav.setItemTextColor(tint);
        for(int i=0;i<TABS.length;i++) {
            String name=i==3?"Mais opções e preferências":DESTINATIONS[i];
            nav.getMenu().add(0,100+i,i,TABS[i]).setIcon(ICONS[i])
                .setContentDescription(name).setTooltipText(name);
        }
        nav.setSelectedItemId(100+tab);
        nav.setOnItemSelectedListener(item->{
            tab=item.getItemId()-100;
            draw(true);
            request("tab","");
            return true;
        });
        root.addView(nav,FILL,WRAP);
        window.setContentView(root);
        draw(true);
        window.show();
        w.setLayout(FILL,FILL);
        int flags=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        w.getInsetsController().setSystemBarsAppearance(dark?0:flags,flags);
        window.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            OnBackInvokedDispatcher.PRIORITY_DEFAULT,()->{
                if(visitorState!=null) visitorBack();
                else if(report!=null) reportBack();
                else if(tab!=0) nav.setSelectedItemId(100);
                else request("back","");
            });
    }
    int dp(float x) {return Math.round(context.getResources().getDisplayMetrics().density*x);}
    static String number(long n) {return n<0?"—":NumberFormat.getIntegerInstance(LOCALE).format(n);}
    static String metric(JSONObject d,String key) {return number(d.optLong(key,-1));}
    LinearLayout vertical() {
        LinearLayout l=new LinearLayout(context);l.setOrientation(LinearLayout.VERTICAL);return l;
    }
    LinearLayout horizontal() {
        LinearLayout l=new LinearLayout(context);l.setGravity(Gravity.CENTER_VERTICAL);return l;
    }
    LinearLayout.LayoutParams weight(float ratio) {return new LinearLayout.LayoutParams(0,WRAP,ratio);}
    TextView label(String text,int size,int color,boolean bold) {
        TextView v=new TextView(context);
        v.setText(text);v.setTextSize(size);v.setTextColor(color);
        v.setTypeface(Typeface.create("sans-serif",bold?Typeface.BOLD:Typeface.NORMAL));
        v.setFontFeatureSettings("tnum");
        v.setIncludeFontPadding(false);
        return v;
    }
    MaterialButton button(String text,int icon,int bg,int color,Runnable run) {
        MaterialButton b=new MaterialButton(context);
        b.setText(text);b.setAllCaps(false);b.setTextSize(14);b.setTextColor(color);
        b.setCornerRadius(dp(12));b.setMinWidth(0);b.setMinimumWidth(0);
        b.setMinHeight(dp(48));b.setMinimumHeight(dp(48));
        b.setPadding(dp(12),0,dp(12),0);
        b.setSingleLine(true);
        b.setInsetTop(dp(6));b.setInsetBottom(dp(6));
        b.setBackgroundTintList(ColorStateList.valueOf(bg));
        b.setElevation(0);
        if(icon!=0) { b.setIconResource(icon);b.setIconSize(dp(18));b.setIconTint(ColorStateList.valueOf(color)); }
        b.setOnClickListener(v->run.run());
        return b;
    }
    ImageView icon(int drawable,int color,int size) {
        ImageView v=new ImageView(context);
        v.setImageResource(drawable);v.setColorFilter(color);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(size),dp(size)));return v;
    }
    void press(View v,Runnable action) {
        v.setFocusable(true);
        v.setMinimumHeight(dp(48));
        v.setForeground(new RippleDrawable(ColorStateList.valueOf(0x2401b4b8),null,new ColorDrawable(Color.WHITE)));
        v.setOnClickListener(x->action.run());
    }
    void gap(LinearLayout parent,int h) {parent.addView(new Space(context),FILL,dp(h));}
    void divide(LinearLayout parent) {
        View v=new View(context);v.setBackgroundColor(line);parent.addView(v,FILL,dp(.65f));
    }
    LinearLayout tonal() {
        MaterialCardView c=new MaterialCardView(context);
        c.setCardBackgroundColor(card);
        c.setRadius(dp(24));c.setStrokeWidth(0);c.setCardElevation(dp(4));
        c.setOutlineAmbientShadowColor(0x6601b4b8);
        c.setOutlineSpotShadowColor(0x8801b4b8);
        LinearLayout inner=horizontal();
        inner.setPadding(dp(8),dp(12),dp(8),dp(12));
        c.addView(inner,FILL,WRAP);
        gap(body,13);body.addView(c,FILL,WRAP);gap(body,9);
        return inner;
    }
    void title(String title) {
        gap(body,6);
        TextView t=label(title,30,ink,true);
        t.setAccessibilityHeading(true);
        body.addView(t);
        gap(body,8);
    }
    void section(String title,Runnable tap) {
        gap(body,8);
        LinearLayout row=horizontal();row.setMinimumHeight(dp(48));
        TextView heading=label(title,20,ink,true);
        heading.setAccessibilityHeading(true);
        row.addView(heading,weight(1));
        if(tap!=null) {
            MaterialButton all=button("Ver tudo",0,Color.TRANSPARENT,accent,tap);
            all.setContentDescription("Ver tudo: "+title);
            row.addView(all);
        }
        body.addView(row,FILL,WRAP);
    }
    LinearLayout entry(LinearLayout parent,int icon,String title,String note,String amount,Runnable tap) {
        LinearLayout row=horizontal();
        row.setMinimumHeight(dp(56));
        if(icon!=0) {
            ImageView image=icon(icon,accent,20);
            image.setPadding(dp(8),dp(8),dp(8),dp(8));
            GradientDrawable bg=new GradientDrawable();bg.setColor(surface);bg.setCornerRadius(dp(12));
            image.setBackground(bg);
            row.addView(image,dp(36),dp(36));
        }
        LinearLayout left=vertical();
        left.setPadding(icon==0?0:dp(10),dp(8),dp(6),dp(8));
        TextView name=label(title,15,ink,true);name.setMaxLines(2);name.setEllipsize(TextUtils.TruncateAt.END);
        left.addView(name);
        if(note!=null && !note.isEmpty()) left.addView(label(note,13,muted,false));
        row.addView(left,weight(1));
        if(amount!=null) row.addView(label(amount,14,ink,true));
        if(tap!=null) {
            row.setContentDescription(title+(TextUtils.isEmpty(note)?"":", "+note)
                +(amount==null || "✓".equals(amount)?"":", "+amount));
            if("✓".equals(amount)) row.setSelected(true);
            row.addView(icon(R.drawable.mr_chevronright,muted,18));
            press(row,tap);
        }
        parent.addView(row,FILL,WRAP); divide(parent);
        return row;
    }
    AlertDialog.Builder dialog(String title) {
        int theme=dark?android.R.style.Theme_Material_Dialog_Alert:android.R.style.Theme_Material_Light_Dialog_Alert;
        return new AlertDialog.Builder(context,theme).setTitle(title).setNegativeButton("Fechar",null);
    }
    void showPopup(AlertDialog.Builder builder) {
        if(popup!=null) popup.dismiss();
        popup=builder.create();
        popup.setOwnerActivity(host);
        popup.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        popup.show();
    }
    void choose(String title,String[] labels,int selected,IntConsumer action) {
        showPopup(dialog(title).setSingleChoiceItems(labels,selected,(dialog,index)->{
            dialog.dismiss();
            action.accept(index);
        }));
    }
    LinearLayout contentDialog(String title) {
        ScrollView scroll=new ScrollView(context);
        LinearLayout content=vertical();
        content.setBackgroundColor(base);
        content.setPadding(dp(22),dp(12),dp(22),dp(16));
        scroll.addView(content,FILL,WRAP);
        showPopup(dialog(title).setView(scroll));
        return content;
    }
    void detail(String title,String message) {
        LinearLayout list=contentDialog(title);
        list.addView(label(message,16,muted,false));
        gap(list,16);
        list.addView(button("Abrir relatórios detalhados",R.drawable.mr_chartcolumn,surface,accent,()->request("legacy","")));
    }
    void filters() {
        List<String> options=new ArrayList<>();
        options.add("Atualizar agora");
        options.add("Escolher site · "+site);
        if(tab==0 || tab==2) options.add("Período · "+periodLabel());
        options.add("Relatórios detalhados");
        showPopup(dialog("Opções").setItems(options.toArray(new String[0]),(dialog,index)->{
            if(index==0) request("refresh","");
            else if(index==1) request("sites","");
            else if(index==options.size()-1) request("legacy","");
            else periods();
        }));
    }
    String periodLabel() {return LABELS[Math.max(0,Arrays.asList(PERIODS).indexOf(period))];}
    void periods() {
        choose("Período",LABELS,Arrays.asList(PERIODS).indexOf(period),i->request("period",PERIODS[i]));
    }
    void sites(JSONArray names,int selected) {
        int count=names==null?0:names.length();
        String[] labels=new String[count+1];
        for(int i=0;i<count;i++) labels[i]=names.optString(i);
        labels[count]="Todos os sites · Pesquisar ou trocar de conta";
        choose("Escolher site",labels,selected>=0 && selected<count?selected:-1,i->{
            if(i==count) request("browse","");
            else request("choose",String.valueOf(i));
        });
    }

    void draw(boolean reset) {
        int scroll=reset?0:scroller.getScrollY();
        body.removeAllViews();
        top.setVisibility(report==null && visitorState==null?View.VISIBLE:View.GONE);
        nav.setVisibility(report==null && visitorState==null?View.VISIBLE:View.GONE);
        visitorHeader=visitorRows=visitorPager=null;
        if(visitorState!=null) renderVisitors();
        else if(report!=null) renderReport();
        else if(tab==3) more();
        else {
            if(tab==1) {
                LinearLayout heading=horizontal();
                heading.addView(label("Ao vivo",29,ink,true),weight(1));
                heading.addView(label("Últimos 5 min",13,positive,true));
                body.addView(heading,FILL,WRAP);
                entry(body,R.drawable.mr_radio,"Visitantes em tempo real",null,null,()->request("liveVisitors",""));
            } else {
                title(tab==0?"Visão geral":"Relatórios");
                if(tab==2) {
                    entry(body,R.drawable.mr_layoutgrid,"Todos os relatórios","Buscar por nome ou categoria",null,this::catalog);
                    entry(body,R.drawable.mr_radio,"Visitantes em tempo real",null,null,()->request("liveVisitors",""));
                    entry(body,R.drawable.mr_filetext,"Registro de visitantes",null,null,()->request("visits",""));
                    section("Canais",null);
                }
                body.addView(button(periodLabel()+"  ⌄",R.drawable.mr_calendardays,surface,ink,this::periods));
            }
            if(loading) {
                LinearProgressIndicator progress=new LinearProgressIndicator(context);
                progress.setIndeterminate(true);
                progress.setIndicatorColor(accent);
                body.addView(progress,FILL,dp(5));
            }
            if(failed || (data==null && !loading)) {
                gap(body,28);
                body.addView(label("Não foi possível carregar os dados deste site.",17,ink,true));
                body.addView(button("Tentar novamente",R.drawable.mr_refreshcw,surface,accent,()->request("refresh","")));
                entry(body,R.drawable.mr_globe,"Escolher outro site",null,null,()->request("browse",""));
            } else if(data!=null) {
                if(tab==0) home(); else if(tab==1) live(); else channels();
            }
            long timestamp=tab==1?liveUpdated:updated;
            if(data!=null && timestamp>0) {
                gap(body,14);
                String time=new SimpleDateFormat(tab==1?"HH:mm:ss":"HH:mm",LOCALE).format(new Date(timestamp));
                body.addView(label("Atualizado às "+time,12,muted,false));
            }
        }
        String target=collapseTarget;
        collapseTarget=null;
        scroller.post(()->{
            View anchor=target==null?null:body.findViewWithTag("page-"+target);
            if(anchor==null) scroller.scrollTo(0,scroll);
            else anchor.requestRectangleOnScreen(new android.graphics.Rect(0,0,anchor.getWidth(),anchor.getHeight()),true);
        });
    }

    void home() {
        gap(body,6);
        body.addView(label("Visitantes únicos",15,muted,false));
        LinearLayout hero=horizontal();
        TextView number=label(metric(data,"visitors"),42,ink,true);
        number.setMaxLines(1);
        number.setAutoSizeTextTypeUniformWithConfiguration(20,42,1,2);
        hero.addView(number,new LinearLayout.LayoutParams(WRAP,dp(60)));
        double change=data.optDouble("change");
        if(Double.isFinite(change)) {
            String sign=change<0?"↓ ":change>0?"↑ ":"";
            TextView badge=label(sign+String.format(LOCALE,"%.1f%%",Math.abs(change)),13,
                change<0?(dark?0xffffb5af:0xff99342b):positive,true);
            badge.setPadding(dp(10),dp(6),dp(10),dp(6));
            GradientDrawable bg=new GradientDrawable();bg.setCornerRadius(dp(18));
            bg.setColor(change<0?(dark?0xff422530:0xffffeeed):(dark?0xff103b34:0xffd9f8ef));
            badge.setBackground(bg);
            hero.addView(new Space(context),dp(10),1);
            hero.addView(badge);
            badge.setContentDescription("Variação sobre o período anterior: "+badge.getText());
        }
        body.addView(hero,FILL,WRAP);
        JSONArray series=data.optJSONArray("series");
        if(series!=null && series.length()>1) {
            body.addView(new ReportChart(this,ReportChart.Kind.SERIES,series,0),FILL,dp(148));
            if(period.equals("today") || period.equals("yesterday"))
                body.addView(label("Visitantes por dia · últimos 7 dias até "+periodLabel().toLowerCase(LOCALE),12,muted,false));
        } else body.addView(label("Evolução indisponível para este período.",14,muted,false));
        LinearLayout stats=tonal();
        summary(stats,"Visitas",metric(data,"visits"));
        summary(stats,"Visualizações",metric(data,"views"));
        JSONArray pages=data.optJSONArray("pages");
        section("Páginas populares",()->pages(contentDialog("Páginas populares"),pages,10));
        pages(body,pages,3);
    }
    void summary(LinearLayout stats,String title,String amount) {
        if(stats.getChildCount()>0) {
            View v=new View(context);v.setBackgroundColor(line);stats.addView(v,dp(1),dp(38));
        }
        LinearLayout block=vertical();
        block.setPadding(dp(10),dp(1),dp(6),dp(1));
        block.addView(label(title,13,muted,false)); gap(block,4);
        block.addView(label(amount,21,ink,true));
        stats.addView(block,weight(1));
    }
    void pages(LinearLayout target,JSONArray list,int max) {
        if(list==null || list.length()==0) {target.addView(label("Sem páginas disponíveis.",14,muted,false));return;}
        for(int i=0;i<Math.min(list.length(),max);i++) {
            JSONObject item=list.optJSONObject(i);
            if(item==null) continue;
            String name=item.optString("label"), value=metric(item,"value");
            entry(target,R.drawable.mr_filetext,name,null,value,()->
                detail(name,periodLabel()+" · "+value+" visualizações"));
        }
    }
    // Clear the native view even if Titanium no longer has a current Activity
    // and cannot broadcast the pause message.
    boolean background;
    final Application.ActivityLifecycleCallbacks privacyLifecycle=new Application.ActivityLifecycleCallbacks() {
        @Override public void onActivityPaused(Activity activity) {
            background=true;
            maskVisitor();
        }
        @Override public void onActivityResumed(Activity activity) { background=false; }
        @Override public void onActivityDestroyed(Activity activity) { dismiss(); }
        @Override public void onActivityCreated(Activity activity,Bundle state) {}
        @Override public void onActivityStarted(Activity activity) {}
        @Override public void onActivityStopped(Activity activity) {}
        @Override public void onActivitySaveInstanceState(Activity activity,Bundle state) {}
    };
    void maskVisitor() {
        if(!visitorSelected()) return;
        if(popup!=null) popup.dismiss();
        JSONObject selected=visitorState.optJSONObject("selected");
        selected.remove("privateFields");
        updateVisitors();
    }
    JSONObject visitorState;
    LinearLayout visitorHeader,visitorRows,visitorPager;
    String visitorQuery="";
    int visitorScroll;
    boolean visitorSelected() {
        return visitorState!=null && visitorState.optJSONObject("selected")!=null;
    }
    void visitorBack() {
        request(visitorSelected()?"visitBack":"visitClose","");
    }
    void receiveVisitors(JSONObject next) {
        if(popup!=null) popup.dismiss();
        boolean selected=visitorSelected();
        boolean reset=visitorState==null || next==null ||
            !visitorState.optString("mode").equals(next.optString("mode"));
        if(reset) {
            visitorQuery="";
            visitorScroll=0;
        } else if(!selected && next.optJSONObject("selected")!=null) visitorScroll=scroller.getScrollY();
        visitorState=next;
        if(background && visitorSelected()) visitorState.optJSONObject("selected").remove("privateFields");
        if(reset || selected!=visitorSelected()) {
            draw(true);
            if(!reset && selected) scroller.post(()->scroller.scrollTo(0,visitorScroll));
        } else updateVisitors();
    }
    void renderVisitors() {
        LinearLayout actions=horizontal();
        actions.addView(button("Voltar",0,surface,accent,this::visitorBack));
        actions.addView(new Space(context),weight(1));
        actions.addView(button("Fechar",0,surface,ink,()->request("visitClose","")));
        body.addView(actions,FILL,WRAP);
        visitorHeader=vertical();
        body.addView(visitorHeader,FILL,WRAP);
        if(!visitorSelected()) {
            EditText search=new EditText(context);
            search.setSingleLine(true);
            search.setHint("Buscar visitantes nesta página");
            search.setTextColor(ink);
            search.setHintTextColor(muted);
            search.setMinimumHeight(dp(48));
            search.setText(visitorQuery);
            search.addTextChangedListener(new TextWatcher() {
                public void beforeTextChanged(CharSequence s,int start,int count,int after) {}
                public void onTextChanged(CharSequence s,int start,int before,int count) {}
                public void afterTextChanged(Editable s) {
                    visitorQuery=s.toString();
                    if(visitorState!=null && !visitorSelected()) filterVisitors();
                }
            });
            body.addView(search,FILL,WRAP);
        }
        visitorRows=vertical();
        visitorPager=horizontal();
        body.addView(visitorRows,FILL,WRAP);
        body.addView(visitorPager,FILL,WRAP);
        updateVisitors();
    }
    void updateVisitors() {
        boolean busy=visitorState.optBoolean("busy"), error=visitorState.optBoolean("error");
        boolean live="live".equals(visitorState.optString("mode"));
        JSONObject selected=visitorState.optJSONObject("selected");
        visitorHeader.removeAllViews();
        visitorPager.removeAllViews();
        visitorRows.removeAllViews();
        String name=live?"Visitantes em tempo real":"Registro de visitantes";
        TextView heading=label(selected==null?name:selected.optString("title"),25,ink,true);
        heading.setAccessibilityHeading(true);
        visitorHeader.addView(heading);
        String period=visitorState.optString("period"), segment=visitorState.optString("segment");
        if(!period.isEmpty()) visitorHeader.addView(label(period,15,muted,false));
        if(!segment.isEmpty()) visitorHeader.addView(label("Segmento: "+segment,14,muted,false));
        if(selected==null) {
            LinearLayout filters=horizontal();
            filters.addView(button("Data",R.drawable.mr_calendardays,surface,accent,
                ()->launchController("visitDate")),weight(1));
            filters.addView(button("Segmento",0,surface,accent,
                ()->launchController("visitSegment")),weight(1));
            visitorHeader.addView(filters,FILL,WRAP);
        }
        if(!busy) visitorHeader.addView(button(error?"Tentar novamente":"Atualizar",R.drawable.mr_refreshcw,
            surface,accent,()->request("visitRefresh","")),FILL,WRAP);
        if(busy || error) {
            TextView status=label(busy?"Atualizando visitas…":"Não foi possível carregar as visitas.",14,muted,true);
            status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            visitorHeader.addView(status);
        }
        if(selected!=null) {
            visitorItems(selected.optJSONArray("fields"),false);
            String id=selected.optString("id","");
            if(selected.optBoolean("hasPrivate") && !id.isEmpty() && !busy) {
                JSONArray fields=selected.optJSONArray("privateFields");
                boolean shown=fields!=null && fields.length()>0;
                MaterialButton toggle=button(shown?"Ocultar dados privados":"Mostrar dados privados",
                    0,surface,accent,()->{
                        if(!background && visitorSelected() && visitorState.optJSONObject("selected")==selected)
                            request("visitPrivacy",id);
                    });
                toggle.setSingleLine(false);
                toggle.setStateDescription(shown?"Dados visíveis":"Dados ocultos");
                visitorRows.addView(toggle,FILL,WRAP);
                if(shown) visitorItems(fields,false);
            }
            TextView timeline=label("Linha do tempo",19,ink,true);
            timeline.setAccessibilityHeading(true);
            visitorRows.addView(timeline);
            JSONArray events=selected.optJSONArray("actions");
            visitorItems(events,true);
            if(events.length()==0 && !busy && !error)
                visitorRows.addView(label("Nenhuma ação registrada.",15,muted,false));
            return;
        }
        JSONArray counters=visitorState.optJSONArray("counters");
        for(int i=0;i<counters.length();i++) {
            JSONObject counter=counters.optJSONObject(i);
            LinearLayout row=vertical();
            row.setPadding(0,dp(6),0,dp(6));
            row.addView(label(counter.optString("title"),14,muted,false));
            row.addView(label(counter.optString("value"),16,accent,true));
            row.setScreenReaderFocusable(true);
            visitorHeader.addView(row,FILL,WRAP);
        }
        filterVisitors();
        if(!busy) {
            if(visitorState.optBoolean("canNewer")) visitorPager.addView(button("Mais recentes",0,surface,
                accent,()->visitorPage("visitNewer")),weight(1));
            if(visitorState.optBoolean("canOlder")) visitorPager.addView(button("Mais antigas",0,surface,
                accent,()->visitorPage("visitOlder")),weight(1));
        }
    }
    void visitorPage(String action) {
        scroller.scrollTo(0,0);
        request(action,"");
    }
    void confirmVisitLink(String handle,String hostname) {
        if(background || !visitorSelected()) return;
        JSONObject owner=visitorState;
        showPopup(dialog("Abrir no navegador?")
            .setMessage("Destino: "+hostname)
            .setNegativeButton("Cancelar",null)
            .setPositiveButton("Abrir",(dialog,index)->{
                if(!background && visitorState==owner && popup==dialog)
                    request("visitLink",handle);
            }));
    }
    void visitorItems(JSONArray items,boolean timeline) {
        for(int i=0;i<items.length();i++) {
            JSONObject item=items.optJSONObject(i);
            LinearLayout row=horizontal();
            row.setPadding(0,dp(10),0,dp(10));
            if(timeline) {
                row.setGravity(Gravity.TOP);
                row.addView(icon(R.drawable.mr_clock,accent,18),dp(24),dp(24));
            }
            LinearLayout text=vertical();
            text.addView(label(item.optString("title"),15,ink,true));
            String value=item.optString("value");
            if(!value.isEmpty()) text.addView(label(value,14,muted,false));
            row.addView(text,weight(1));
            row.setScreenReaderFocusable(true);
            visitorRows.addView(row,FILL,WRAP);
            String handle=item.optString("link",""), hostname=item.optString("host","");
            if(!handle.isEmpty() && !hostname.isEmpty() && !visitorState.optBoolean("busy")) {
                MaterialButton open=button("Abrir no navegador",R.drawable.mr_globe,surface,accent,
                    ()->confirmVisitLink(handle,hostname));
                open.setSingleLine(false);
                open.setContentDescription("Abrir "+hostname+" no navegador. Requer confirmação.");
                visitorRows.addView(open,FILL,WRAP);
            }
            divide(visitorRows);
        }
    }
    void filterVisitors() {
        visitorRows.removeAllViews();
        String term=visitorQuery.trim().toLowerCase(LOCALE);
        JSONArray rows=visitorState.optJSONArray("rows");
        boolean busy=visitorState.optBoolean("busy");
        for(int i=0;i<rows.length();i++) {
            JSONObject row=rows.optJSONObject(i);
            String id=row.optString("id"), name=row.optString("title");
            String note=row.optString("subtitle"), time=row.optString("time");
            if(!(name+" "+note+" "+time).toLowerCase(LOCALE).contains(term)) continue;
            Runnable select=busy || id.isEmpty()?null:()->request("visitSelect",id);
            String description=note.isEmpty()?time:time.isEmpty()?note:time+" · "+note;
            entry(visitorRows,0,name,description,null,select);
        }
        if(visitorRows.getChildCount()==0 && !busy && !visitorState.optBoolean("error"))
            visitorRows.addView(label(term.isEmpty()?"Nenhuma visita neste período.":"Nenhum resultado nesta página.",
                15,muted,false));
    }

    void reportBack() {
        query="";
        request(report.optBoolean("canBack")?"detailBack":"detailClose","");
    }
    void launchController(String action) {
        // Remove the native layer before Alloy opens its modal window.
        dismiss();
        request(action,"");
    }
    void renderReport() {
        boolean busy=report.optBoolean("busy");
        LinearLayout actions=horizontal();
        actions.addView(button("Voltar",0,surface,accent,this::reportBack));
        actions.addView(new Space(context),weight(1));
        actions.addView(button("Fechar",0,surface,ink,()->request("detailClose","")));
        body.addView(actions,FILL,WRAP);
        title(report.optString("title"));
        LinearLayout filters=horizontal();
        filters.addView(button("Data",R.drawable.mr_calendardays,surface,accent,
            ()->launchController("detailDate")),weight(1));
        filters.addView(button("Segmento",0,surface,accent,
            ()->launchController("detailSegment")),weight(1));
        body.addView(filters,FILL,WRAP);
        body.addView(button("Abrir relatório avançado",0,surface,ink,
            ()->launchController("detailAdvanced")),FILL,WRAP);
        if(busy) {
            LinearProgressIndicator progress=new LinearProgressIndicator(context);
            progress.setIndeterminate(true);
            progress.setContentDescription("Carregando relatório");
            body.addView(progress,FILL,dp(5));
        }
        JSONArray sections=report.optJSONArray("sections");
        boolean sectionError=false;
        for(int i=0;i<sections.length();i++) sectionError|=sections.optJSONObject(i).optBoolean("error");
        if(report.optBoolean("error") && !sectionError) retry(body,busy);
        if(sections.length()==0) {
            if(!busy && !report.optBoolean("error")) body.addView(label("Sem dados.",15,muted,false));
            return;
        }
        EditText search=new EditText(context);
        search.setSingleLine(true);
        search.setHint("Buscar nos resultados");
        search.setTextColor(ink);
        search.setHintTextColor(muted);
        search.setText(query);
        search.setMinimumHeight(dp(48));
        body.addView(search,FILL,WRAP);
        LinearLayout results=vertical();
        body.addView(results,FILL,WRAP);
        Runnable filter=()->{
            results.removeAllViews();
            String term=query.trim().toLowerCase(LOCALE);
            for(int i=0;i<sections.length();i++) renderSection(results,sections.optJSONObject(i),term,busy,sections.length()>1);
        };
        search.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s,int start,int count,int after) {}
            public void onTextChanged(CharSequence s,int start,int before,int count) {}
            public void afterTextChanged(Editable s) { query=s.toString(); filter.run(); }
        });
        filter.run();
    }
    void retry(LinearLayout panel,boolean busy) {
        panel.addView(label("Não foi possível carregar os dados.",15,ink,true));
        if(!busy) panel.addView(button("Tentar novamente",R.drawable.mr_refreshcw,surface,accent,
            ()->request("detailRetry","")));
    }
    void pickMetric(JSONObject section) {
        JSONArray metrics=section.optJSONArray("metrics");
        String[] labels=new String[metrics.length()];
        int selected=-1;
        for(int i=0;i<labels.length;i++) {
            JSONObject metric=metrics.optJSONObject(i);
            labels[i]=metric.optString("title");
            if(metric.optString("id").equals(section.optString("metric"))) selected=i;
        }
        choose("Métrica",labels,selected,index->request("detailMetric",
            section.optString("id")+"|"+metrics.optJSONObject(index).optString("id")));
    }
    GraphViewer viewer;
    final android.util.LruCache<String,Bitmap> graphCache=new android.util.LruCache<>(2);

    Bitmap graphBitmap(JSONObject graph) {
        if(graph.optBoolean("busy") || graph.optBoolean("error")) return null;
        String png=graph.optString("png","");
        if(png.isEmpty() || png.length()>1048576) return null;
        Bitmap cached=graphCache.get(png);
        if(cached!=null) return cached;
        try {
            byte[] bytes=android.util.Base64.decode(png,android.util.Base64.DEFAULT);
            BitmapFactory.Options options=new BitmapFactory.Options();
            options.inJustDecodeBounds=true;
            BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
            if(!"image/png".equals(options.outMimeType) || options.outWidth<=0 || options.outHeight<=0
                || options.outWidth>16384 || options.outHeight>16384) return null;
            options.inJustDecodeBounds=false;
            options.inSampleSize=1;
            while(Math.max(options.outWidth,options.outHeight)/options.inSampleSize>2048)
                options.inSampleSize*=2;
            Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
            if(bitmap!=null) graphCache.put(png,bitmap);
            return bitmap;
        } catch(IllegalArgumentException ignored) { return null; }
    }
    String graphMode(JSONObject graph) {
        return graph.optBoolean("evolutionAvailable") &&
            (!graph.optBoolean("staticAvailable") || "evolution".equals(graph.optString("mode")))
            ?"evolution":"static";
    }
    String graphName(String mode) {
        return "static".equals(mode)?"Gráfico estático":"Evolução";
    }
    String graphMetric(JSONObject section) {
        JSONObject graph=section.optJSONObject("graph");
        String id=graph.optString("metric","");
        JSONArray choices=graph.optJSONArray("choices");
        if(choices==null || choices.length()==0) {
            choices=section.optJSONArray("metrics");
            if(id.isEmpty()) id=section.optString("metric");
        }
        for(int i=0;i<choices.length();i++) {
            JSONObject choice=choices.optJSONObject(i);
            if(id.equals(choice.optString("id"))) return choice.optString("title");
        }
        return id;
    }
    String graphLabel(JSONObject section) {
        return graphName(graphMode(section.optJSONObject("graph")))+", "+section.optString("title")+
            ", "+graphMetric(section)+", "+section.optString("date");
    }
    void graphChoices(JSONObject section) {
        JSONObject graph=section.optJSONObject("graph");
        JSONArray choices=graph.optJSONArray("choices");
        String[] labels=new String[choices.length()];
        int selected=-1;
        for(int i=0;i<labels.length;i++) {
            JSONObject choice=choices.optJSONObject(i);
            labels[i]=choice.optString("title");
            if(choice.optString("id").equals(graph.optString("metric"))) selected=i;
        }
        choose("Métrica do gráfico",labels,selected,index->request("detailGraphMetric",
            section.optString("id")+"|"+choices.optJSONObject(index).optString("id")));
    }
    void graphControls(LinearLayout controls,JSONObject section,Bitmap bitmap,boolean busy) {
        JSONObject graph=section.optJSONObject("graph");
        String prefix=section.optString("id")+"|", mode=graphMode(graph);
        boolean loading=graph.optBoolean("busy");
        boolean error=graph.optBoolean("error") || (bitmap==null && !graph.optString("png","").isEmpty());
        if(loading || error) {
            TextView status=label(loading?"Carregando gráfico…":"Gráfico indisponível",14,ink,true);
            status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            controls.addView(status);
        }
        if(loading || busy) return;
        if(bitmap==null) controls.addView(button(error?"Tentar novamente":"Carregar gráfico",0,surface,accent,
            ()->request("detailGraph",prefix+mode)));
        if(graph.optBoolean("staticAvailable") && graph.optBoolean("evolutionAvailable")) {
            String other="static".equals(mode)?"evolution":"static";
            controls.addView(button("Ver "+graphName(other).toLowerCase(LOCALE),0,surface,accent,
                ()->request("detailGraph",prefix+other)));
        }
        JSONArray choices=graph.optJSONArray("choices");
        if(choices!=null && choices.length()>0)
            controls.addView(button("Métrica: "+graphMetric(section),0,surface,accent,()->graphChoices(section)));
    }
    void inlineGraph(LinearLayout panel,JSONObject section,boolean busy) {
        JSONObject graph=section.optJSONObject("graph");
        if(graph==null || !(graph.optBoolean("staticAvailable") || graph.optBoolean("evolutionAvailable"))) return;
        Bitmap bitmap=graphBitmap(graph);
        panel.addView(label(graphName(graphMode(graph)),15,ink,true));
        graphControls(panel,section,bitmap,busy);
        if(bitmap==null) return;
        ImageView image=new ImageView(context);
        image.setImageBitmap(bitmap);
        image.setBackgroundColor(Color.WHITE);
        image.setScaleType(ImageView.ScaleType.FIT_CENTER);
        image.setAdjustViewBounds(true);
        image.setMaxHeight(dp(300));
        image.setContentDescription(graphLabel(section)+". Abrir em tela cheia");
        press(image,()->{
            if(viewer==null) {
                viewer=new GraphViewer(section.optString("id"));
                viewer.update();
            }
        });
        panel.addView(image,FILL,WRAP);
        gap(panel,8);
    }

    final class GraphViewer {
        final String id;
        final Dialog dialog=new Dialog(context,R.style.ReportsSurface);
        final ZoomImage image=new ZoomImage();
        final LinearLayout root=vertical(), controls=horizontal();
        final HorizontalScrollView strip=new HorizontalScrollView(context);
        final TextView caption=label("",14,ink,true);
        GraphViewer(String id) {
            this.id=id;
            dialog.setOwnerActivity(host);
            Window w=dialog.getWindow();
            w.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            w.setBackgroundDrawable(new ColorDrawable(base));
            w.setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,insets)->{
                Insets area=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                v.setPadding(area.left,area.top,area.right,area.bottom);
                return WindowInsets.CONSUMED;
            });
            strip.addView(controls,WRAP,WRAP);
            root.addView(caption,FILL,WRAP);
            root.addView(image,new LinearLayout.LayoutParams(FILL,0,1));
            root.addView(strip,FILL,WRAP);
            image.setOnClickListener(v->toggle(strip.getVisibility()!=View.VISIBLE));
            dialog.setContentView(root);
            dialog.setOnDismissListener(d->{
                image.setImageDrawable(null);
                if(viewer==this) viewer=null;
            });
        }
        void toggle(boolean visible) {
            strip.setVisibility(visible?View.VISIBLE:View.GONE);
            caption.setVisibility(strip.getVisibility());
        }
        void update() {
            JSONArray sections=report==null?null:report.optJSONArray("sections");
            JSONObject section=null;
            for(int i=0;sections!=null && i<sections.length();i++) {
                JSONObject item=sections.optJSONObject(i);
                if(id.equals(item.optString("id"))) { section=item; break; }
            }
            JSONObject graph=section==null || section.optBoolean("error")?null:section.optJSONObject("graph");
            if(graph==null || !(graph.optBoolean("staticAvailable") || graph.optBoolean("evolutionAvailable"))) {
                dialog.dismiss();
                viewer=null;
                return;
            }
            Bitmap bitmap=graphBitmap(graph);
            if(image.bitmap!=bitmap) image.display(bitmap);
            if(bitmap==null) toggle(true);
            caption.setText(graphLabel(section));
            image.setContentDescription(graphLabel(section)+". Toque para mostrar ou ocultar controles");
            controls.removeAllViews();
            controls.addView(button("Fechar",0,surface,ink,dialog::dismiss));
            if(bitmap!=null) {
                controls.addView(button("Ampliar",0,surface,accent,()->image.zoom(1.5f)));
                controls.addView(button("Reduzir",0,surface,accent,()->image.zoom(1/1.5f)));
                controls.addView(button("Girar",0,surface,accent,image::rotateGraph));
            }
            graphControls(controls,section,bitmap,report.optBoolean("busy"));
            if(!dialog.isShowing()) {
                dialog.show();
                dialog.getWindow().setLayout(FILL,FILL);
            }
        }
    }

    final class ZoomImage extends ImageView {
        Bitmap bitmap;
        float scale=1, xOffset, yOffset;
        int angle;
        final ScaleGestureDetector pinch;
        final GestureDetector gestures;
        ZoomImage() {
            super(Dashboard.this.context);
            setScaleType(ScaleType.MATRIX);
            setBackgroundColor(Color.WHITE);
            setFocusable(true);
            pinch=new ScaleGestureDetector(getContext(),new ScaleGestureDetector.SimpleOnScaleGestureListener() {
                @Override public boolean onScale(ScaleGestureDetector detector) {
                    zoom(detector.getScaleFactor());
                    return true;
                }
            });
            gestures=new GestureDetector(getContext(),new GestureDetector.SimpleOnGestureListener() {
                @Override public boolean onDown(MotionEvent e) { return true; }
                @Override public boolean onSingleTapUp(MotionEvent e) { return performClick(); }
                @Override public boolean onScroll(MotionEvent a,MotionEvent b,float dx,float dy) {
                    if(!pinch.isInProgress()) { xOffset-=dx; yOffset-=dy; fit(); }
                    return true;
                }
            });
        }
        @Override public boolean onTouchEvent(MotionEvent event) {
            pinch.onTouchEvent(event);
            gestures.onTouchEvent(event);
            return true;
        }
        @Override protected void onSizeChanged(int w,int h,int oldW,int oldH) {
            super.onSizeChanged(w,h,oldW,oldH);
            fit();
        }
        void display(Bitmap next) {
            bitmap=next;
            setImageBitmap(next);
            scale=1;
            xOffset=yOffset=0;
            fit();
        }
        void rotateGraph() {
            angle=(angle+90)%360;
            xOffset=yOffset=0;
            fit();
        }
        void zoom(float factor) {
            scale=Math.max(1,Math.min(8,scale*factor));
            fit();
        }
        void fit() {
            if(bitmap==null || getWidth()==0 || getHeight()==0) return;
            float w=getDrawable().getIntrinsicWidth(), h=getDrawable().getIntrinsicHeight();
            boolean sideways=angle%180!=0;
            float width=sideways?h:w, height=sideways?w:h;
            float ratio=scale*Math.min(getWidth()/width,getHeight()/height);
            float dx=Math.max(0,(width*ratio-getWidth())/2), dy=Math.max(0,(height*ratio-getHeight())/2);
            xOffset=Math.min(dx,Math.max(-dx,xOffset));
            yOffset=Math.min(dy,Math.max(-dy,yOffset));
            Matrix matrix=new Matrix();
            matrix.setTranslate(-w/2,-h/2);
            matrix.postRotate(angle);
            matrix.postScale(ratio,ratio);
            matrix.postTranslate(getWidth()/2f+xOffset,getHeight()/2f+yOffset);
            setImageMatrix(matrix);
        }
    }
    MaterialButton metricTile(String sectionId,String metricId,String title,String value,
                              boolean selected,boolean busy) {
        MaterialButton tile=button((selected?"✓  ":"")+title+"\n"+value,0,
            selected?surface:base,selected?accent:ink,
            ()->request("detailMetric",sectionId+"|"+metricId));
        tile.setSingleLine(false);
        tile.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        tile.setPadding(dp(16),dp(14),dp(16),dp(14));
        tile.setStrokeColor(ColorStateList.valueOf(selected?accent:line));
        tile.setStrokeWidth(dp(selected?2:1));
        tile.setContentDescription(title+", "+value);
        tile.setSelected(selected);
        tile.setStateDescription(selected?"Métrica selecionada":"Métrica não selecionada");
        tile.setEnabled(!busy);
        return tile;
    }
    void renderSection(LinearLayout parent,JSONObject section,String term,boolean busy,boolean canFocus) {
        String id=section.optString("id"), name=section.optString("title");
        MaterialCardView container=new MaterialCardView(context);
        container.setCardBackgroundColor(card);
        container.setRadius(dp(20));
        container.setStrokeWidth(0);
        LinearLayout panel=vertical();
        panel.setPadding(dp(16),dp(16),dp(16),dp(16));
        container.addView(panel,FILL,WRAP);
        gap(parent,14);
        parent.addView(container,FILL,WRAP);
        TextView heading=canFocus ?
            button(name+"  ›",0,surface,accent,()->{ query=""; request("detailFocus",id); }) :
            label(name,19,ink,true);
        if(canFocus) {
            heading.setContentDescription("Abrir relatório: "+name);
            heading.setMinHeight(dp(48));
            heading.setSingleLine(false);
        }
        heading.setAccessibilityHeading(true);
        panel.addView(heading);
        panel.addView(label(section.optString("date"),13,muted,false));
        JSONArray metrics=section.optJSONArray("metrics");
        boolean flat=metrics.length()==0;
        String current=section.optString("metric");
        for(int i=0;i<metrics.length();i++) {
            JSONObject metric=metrics.optJSONObject(i);
            if(current.equals(metric.optString("id"))) {
                current=metric.optString("title");
                break;
            }
        }
        if(metrics.length()>1 && !busy)
            entry(panel,0,"Métrica",current,null,()->pickMetric(section));
        else if(!flat && !current.isEmpty()) panel.addView(label(current,15,accent,true));
        if(section.optBoolean("error")) retry(panel,busy);
        else inlineGraph(panel,section,busy);
        JSONArray rows=section.optJSONArray("rows");
        double max=0;
        for(int i=0;i<rows.length();i++) {
            double n=rows.optJSONObject(i).optDouble("chartValue",Double.NaN);
            if(Double.isFinite(n)) max=Math.max(max,n);
        }
        int shown=0;
        for(int i=0;i<rows.length();i++) {
            JSONObject row=rows.optJSONObject(i);
            String title=row.optString("title"), value=row.optString("value"), child=row.optString("child");
            if(!(name+" "+title+" "+value).toLowerCase(LOCALE).contains(term)) continue;
            shown++;
            String metricId=flat && !row.isNull("metricId")?row.optString("metricId"):"";
            View line;
            if(!metricId.isEmpty()) {
                line=metricTile(id,metricId,title,value,metricId.equals(current),busy);
                panel.addView(line,FILL,WRAP);
            } else {
                Runnable drill=busy || child.isEmpty()?null:()->{
                    query="";
                    request("detailChild",id+"|"+child);
                };
                int icon=0;
                switch(row.optString("symbol")) {
                    case "browser": icon=R.drawable.mr_globe; break;
                    case "system": icon=R.drawable.mr_settings2; break;
                    case "phone": icon=R.drawable.mr_smartphone; break;
                    case "desktop": icon=R.drawable.mr_monitor; break;
                    case "tablet": icon=R.drawable.mr_tablet; break;
                }
                LinearLayout item=entry(panel,icon,title,null,value,drill);
                String flag=row.optString("flag");
                if(!flag.isEmpty()) {
                    TextView badge=label(flag,19,ink,false);
                    badge.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                    item.addView(badge,0,new LinearLayout.LayoutParams(dp(36),WRAP));
                }
                line=item;
            }
            double n=row.optDouble("chartValue",Double.NaN);
            if(section.optBoolean("chartsEnabled",true) && max>0 && Double.isFinite(n)) {
                LinearProgressIndicator bar=new LinearProgressIndicator(context);
                bar.setIndicatorColor(accent);
                bar.setTrackColor(surface);
                bar.setMax(1000);
                bar.setProgress((int)Math.round(1000*(n/max)));
                bar.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                panel.addView(bar,FILL,dp(5));
                line.setFocusable(true);
                line.setContentDescription(title+", "+(flat?"":current+", ")+value+", barra de "+
                    Math.round(100*(n/max))+"% do maior valor");
            }
        }
        if(shown==0 && !busy && !section.optBoolean("error"))
            panel.addView(label(term.isEmpty()?"Sem dados.":"Nenhum resultado.",14,muted,false));
        if(section.optBoolean("expanded") && !busy)
            panel.addView(button("Mostrar menos",0,surface,accent,()->{
                collapseTarget=id;
                request("detailLess",id);
            }),FILL,WRAP);
        if(section.optBoolean("more") && !busy) {
            MaterialButton more=button("Mostrar mais",0,surface,accent,()->request("detailMore",id));
            more.setTag("page-"+id);
            panel.addView(more,FILL,WRAP);
        }
    }
    void catalog() {
        LinearLayout panel=contentDialog("Todos os relatórios");
        // The search field is added after the asynchronous metadata response.
        popup.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM);
        catalogPanel=panel;
        popup.setOnDismissListener(dialog->{ if(catalogPanel==panel) catalogPanel=null; });
        panel.addView(label("Carregando relatórios…",16,muted,false));
        request("catalog","");
    }
    void renderCatalog(JSONArray items) {
        LinearLayout panel=catalogPanel;
        panel.removeAllViews();
        if(items==null || items.length()==0) {
            panel.addView(label(items==null?"Não foi possível carregar os relatórios.":"Nenhum relatório disponível.",16,ink,true));
            panel.addView(button("Tentar novamente",R.drawable.mr_refreshcw,surface,accent,this::catalog));
            return;
        }
        EditText search=new EditText(context);
        search.setSingleLine(true);
        search.setHint("Buscar relatório ou categoria");
        search.setTextColor(ink);
        search.setHintTextColor(muted);
        search.setMinimumHeight(dp(48));
        panel.addView(search,FILL,WRAP);
        LinearLayout results=vertical();
        panel.addView(results,FILL,WRAP);
        Map<String,List<Integer>> groups=new LinkedHashMap<>();
        for(int i=0;i<items.length();i++) {
            String category=items.optJSONObject(i).optString("category");
            groups.computeIfAbsent(category,k->new ArrayList<>()).add(i);
        }
        Runnable filter=()->{
            results.removeAllViews();
            String query=search.getText().toString().trim().toLowerCase(LOCALE);
            for(String category:groups.keySet()) {
                boolean heading=false;
                for(int index:groups.get(category)) {
                    String name=items.optJSONObject(index).optString("name");
                    if(!(category+" "+name).toLowerCase(LOCALE).contains(query)) continue;
                    String id=String.valueOf(index);
                    if(!heading && !category.isEmpty()) {
                        gap(results,12);
                        entry(results,R.drawable.mr_chartcolumn,category,"Ver categoria",null,()->request("category",id));
                        heading=true;
                    }
                    entry(results,0,name,null,null,()->request("report",id));
                }
            }
            if(results.getChildCount()==0) results.addView(label("Nenhum resultado",15,muted,false));
        };
        search.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s,int start,int count,int after) {}
            public void onTextChanged(CharSequence s,int start,int before,int count) {}
            public void afterTextChanged(Editable s) { filter.run(); }
        });
        filter.run();
    }
    void channels() {
        JSONArray channels=data.optJSONArray("channels");
        long total=data.optLong("visits",-1);
        if(channels==null) channels=new JSONArray();
        long sum=0;
        for(int i=0;i<channels.length();i++) sum+=channels.optJSONObject(i).optLong("value");
        if(total>0 && sum<=total) {
            ReportChart donut=new ReportChart(this,ReportChart.Kind.CHANNELS,channels,total);
            donut.setFocusable(true);
            donut.setContentDescription("Gráfico de canais, "+periodLabel()+". "+number(total)+
                " visitas. "+(sum<total?"Distribuição parcial. ":"")+"Valores por canal na lista abaixo.");
            body.addView(donut,FILL,dp(210));
        }
        section("Origem das visitas",null);
        if(channels.length()==0) body.addView(label(total==0?"Sem visitas neste período.":"Canais indisponíveis.",15,muted,false));
        if(total>0 && sum!=total) body.addView(label("Distribuição parcial dos canais.",13,muted,false));
        for(int i=0;i<channels.length();i++) {
            JSONObject item=channels.optJSONObject(i);
            String name=item.optString("label"),value=metric(item,"value");
            String share=total>0 && sum<=total?String.format(LOCALE,"%.1f%%",100.0*item.optLong("value")/total):"—";
            LinearLayout row=entry(body,0,name,null,value+"     "+share,()->
                detail(name,periodLabel()+" · "+value+" visitas · "+share));
            View dot=new View(context);
            GradientDrawable circle=new GradientDrawable();circle.setShape(GradientDrawable.OVAL);
            circle.setColor(ReportChart.PALETTE[i%ReportChart.PALETTE.length]);dot.setBackground(circle);
            LinearLayout.LayoutParams dotParams=new LinearLayout.LayoutParams(dp(11),dp(11));
            dotParams.rightMargin=dp(10);row.addView(dot,0,dotParams);
        }
        gap(body,12);
        entry(body,R.drawable.mr_chartcolumn,"Relatórios detalhados","Abrir a navegação clássica",null,()->request("legacy",""));
        entry(body,R.drawable.mr_filetext,"Páginas",null,null,()->pages(contentDialog("Páginas populares"),data.optJSONArray("pages"),10));
    }

    static String city(JSONObject row) {
        String country=row.optString("country","");
        String flag="";
        if(country.matches("[A-Z]{2}")) for(char letter:country.toCharArray()) flag+=new String(Character.toChars(127397+letter));
        String name=row.optString("city","");
        return (flag.isEmpty()?"":flag+"  ")+(name.trim().isEmpty()?"Local desconhecido":name);
    }
    static String device(String value) {
        switch(value) { case "phone":return "Celular";case "desktop":return "Desktop";case "tablet":return "Tablet";default:return "Outro"; }
    }
    void live() {
        JSONObject live=liveData;
        if(live==null || System.currentTimeMillis()-liveUpdated>=300000) {
            body.addView(button("Atualização pendente",R.drawable.mr_refreshcw,surface,accent,()->request("refresh","")));
            return;
        }
        gap(body,16);
        LinearLayout hero=horizontal();
        hero.addView(label(metric(live,"visitors"),44,ink,true));
        hero.addView(new Space(context),dp(12),1);
        hero.addView(label("visitantes\nativos agora",14,muted,true));
        body.addView(hero,FILL,WRAP);
        JSONArray items=live.optJSONArray("rows");
        final JSONArray rows=items==null?new JSONArray():items;
        ReportChart map=new ReportChart(this,ReportChart.Kind.WORLD,rows,0);
        map.setContentDescription("Mapa de visitas nos últimos cinco minutos. Abrir lista por cidade.");
        press(map,()->cities(rows));
        body.addView(map,FILL,dp(138));
        body.addView(button("Visitas por cidade",R.drawable.mr_mappin,Color.TRANSPARENT,accent,()->cities(rows)));
        LinearLayout devices=tonal();
        String[] labels={"phone","desktop","tablet"};
        int[] icons={R.drawable.mr_smartphone,R.drawable.mr_monitor,R.drawable.mr_tablet};
        for(int i=0;i<labels.length;i++) {
            String key=labels[i];
            if(i>0) {View divider=new View(context);divider.setBackgroundColor(line);devices.addView(divider,dp(1),dp(38));}
            LinearLayout item=vertical();item.setGravity(Gravity.CENTER);
            LinearLayout counter=horizontal();
            counter.addView(icon(icons[i],accent,19));
            counter.addView(label(" "+metric(live,key),19,ink,true));
            item.addView(counter);gap(item,4);
            item.addView(label(device(key),13,muted,false));
            item.setContentDescription("Ver visitas: "+device(key)+", "+(live.isNull(key)?"contagem indisponível":metric(live,key)));
            press(item,()->visits(contentDialog("Visitas · "+device(key)),rows,key,rows.length()));
            devices.addView(item,weight(1));
        }
        boolean partial=live.isNull("phone");
        body.addView(label(partial?"Amostra parcial · totais por dispositivo indisponíveis":
            "Visitas por dispositivo"+(live.optInt("other")>0?" · Outros: "+live.optInt("other"):""),12,muted,false));
        section("Últimas visitas",()->request("liveVisitors",""));
        visits(body,rows,null,3);
    }
    void cities(JSONArray rows) {
        LinearLayout list=contentDialog("Visitas por cidade");
        Map<String,Integer> counts=new LinkedHashMap<>();
        for(int i=0;i<rows.length();i++) counts.merge(city(rows.optJSONObject(i)),1,Integer::sum);
        if(counts.isEmpty()) list.addView(label("Sem localização disponível.",15,muted,false));
        counts.entrySet().stream().sorted(Map.Entry.<String,Integer>comparingByValue().reversed())
            .forEach(item->entry(list,0,item.getKey(),null,number(item.getValue()),null));
    }
    void visits(LinearLayout parent,JSONArray rows,String filter,int limit) {
        int shown=0;
        for(int i=0;i<rows.length() && shown<limit;i++) {
            JSONObject v=rows.optJSONObject(i);
            String kind=v.optString("device");
            if(filter!=null && !kind.equals(filter)) continue;
            long when=v.optLong("time")*1000;
            long seconds=(System.currentTimeMillis()-when)/1000;
            if(seconds<0 || seconds>=300) continue;
            String relative=seconds<60?"Agora":"há "+seconds/60+" min";
            String source=v.optString("source");
            if(source.isEmpty()) source="Origem desconhecida";
            String details=source+" · "+device(kind)+" · "+new SimpleDateFormat("HH:mm:ss",LOCALE).format(new Date(when));
            entry(parent,0,city(v),source,relative,()->detail(city(v),details));
            shown++;
        }
        if(shown==0) parent.addView(label("Sem visitas disponíveis nos últimos 5 min.",14,muted,false));
    }
    void more() {
        title("Mais");
        entry(body,R.drawable.mr_settings2,"Configurações","Idioma, relatórios e conexão",null,()->request("preferences",""));
        entry(body,R.drawable.mr_clock,"Atualização ao vivo",seconds+" segundos após cada resposta",null,this::intervals);
        entry(body,R.drawable.mr_house,"Tela inicial",DESTINATIONS[Math.max(0,Arrays.asList(STARTS).indexOf(start))],null,this::startScreen);
        entry(body,R.drawable.mr_filetext,"Registro de visitantes","Abrir para o site atual",null,()->request("visits",""));
        entry(body,R.drawable.mr_circleuserround,"Conta e servidor","Gerenciar contas do Matomo",null,()->request("accounts",""));
        entry(body,R.drawable.mr_globe,"Sites",site,null,()->request("sites",""));
        entry(body,R.drawable.mr_layoutgrid,"Widgets","Ao vivo e Last Visits",null,this::widgets);
        entry(body,R.drawable.mr_moon,"Aparência",dark?"Escura":"Clara",null,this::appearance);
        entry(body,R.drawable.mr_chartcolumn,"Relatórios clássicos",null,null,()->request("legacy",""));
    }
    void intervals() {
        String[] labels=new String[INTERVALS.length];
        int selected=-1;
        for(int i=0;i<INTERVALS.length;i++) {
            labels[i]=INTERVALS[i]+" segundos";
            if(seconds==INTERVALS[i]) selected=i;
        }
        choose("Atualização ao vivo",labels,selected,i->request("seconds",String.valueOf(INTERVALS[i])));
    }
    void startScreen() {
        choose("Tela inicial",DESTINATIONS,Arrays.asList(STARTS).indexOf(start),i->request("start",STARTS[i]));
    }
    void widgets() {
        String[] names={"Ao vivo","Last Visits"};
        showPopup(dialog("Adicionar à tela inicial").setItems(names,(dialog,index)->{
            AppWidgetManager manager=AppWidgetManager.getInstance(host);
            Class<?> type=index==0?Live.class:Visits.class;
            boolean added=manager.isRequestPinAppWidgetSupported() &&
                manager.requestPinAppWidget(new ComponentName(host,type),null,null);
            Toast.makeText(context,added?
                "Após adicionar, toque no site do widget para escolher uma configuração independente.":
                "Abra Widgets na tela inicial e selecione Matomo.",Toast.LENGTH_LONG).show();
        }));
    }
    void appearance() {
        String[] modes={"system","light","dark"},names={"Sistema","Clara","Escura"};
        int selected=Arrays.asList(modes).indexOf(prefs.getString("mode","system"));
        choose("Aparência",names,selected,i->{
            prefs.edit().putString("mode",modes[i]).apply();
            window.dismiss();
            setup();
        });
    }
}
