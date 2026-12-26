package org.piwik.mobile2.widgets;

import android.app.PendingIntent;
import android.app.AlarmManager;
import android.appwidget.*;
import android.content.*;
import android.graphics.*;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import org.json.*;
import org.piwik.mobile2.R;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;

public abstract class Panel extends AppWidgetProvider {
    static File path(Context c, String name) {
        return new File(new File(c.getDir("appdata", 0), "widgets"), name);
    }
    static JSONObject read(Context c, String name) {
        try (BufferedReader input = new BufferedReader(new InputStreamReader(
                new FileInputStream(path(c, name)), "UTF-8"))) {
            return new JSONObject(input.readLine());
        } catch (IOException | JSONException e) { return new JSONObject(); }
    }
    @Override public void onDeleted(Context c, int[] ids) {
        for (int id : ids) {
            alarm(c).cancel(expiry(c,id));
            path(c, "w"+id).delete();
            path(c, "w"+id+".data").delete();
        }
    }
    private static AlarmManager alarm(Context c) {
        return (AlarmManager)c.getSystemService(Context.ALARM_SERVICE);
    }
    private static PendingIntent expiry(Context c, int id) {
        return PendingIntent.getBroadcast(c, id, new Intent(c,Refresh.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) render(c, m, id);
    }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) {
        render(c, m, id);
    }
    static PendingIntent click(Context c, Intent intent, int id) {
        return PendingIntent.getActivity(c, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static String day(String date) {
        if (date.length() != 10) return "—";
        return date.substring(8)+"/"+date.substring(5,7);
    }
    static String period(String range) {
        if ("today".equals(range)) return "Hoje";
        String[] dates = range.split(",");
        return dates.length == 2 ? day(dates[0])+" – "+day(dates[1]) : "—";
    }
    static void render(Context c, AppWidgetManager m, int id) {
        AppWidgetProviderInfo info = m.getAppWidgetInfo(id);
        if (info == null) return;
        boolean live = info.provider.getClassName().equals(Live.class.getName());
        Bundle size = m.getAppWidgetOptions(id);
        boolean landscape = c.getResources().getConfiguration().orientation == 2;
        int w = size.getInt(landscape ? "appWidgetMaxWidth" : "appWidgetMinWidth", 250);
        int h = size.getInt(landscape ? "appWidgetMinHeight" : "appWidgetMaxHeight", 160);
        m.updateAppWidget(id, views(c,id,live,w,h));
    }
    static RemoteViews views(Context c, int id, boolean live, int w, int h) {
        float scale = Math.max(1, c.getResources().getConfiguration().fontScale);
        boolean mini = h < 106 * scale || w < 125 * scale;
        boolean small = w < 245 * scale;
        RemoteViews v = new RemoteViews(c.getPackageName(), mini ? R.layout.mw_mini : R.layout.mw_panel);
        JSONObject cfg = read(c, "w"+id);
        JSONObject site = read(c, "sites").optJSONObject(cfg.optString("key"));
        JSONObject data = read(c, "w"+id+".data");
        boolean valid = site != null && cfg.optString("rev").equals(data.optString("rev"))
            && data.has("total") && !data.optBoolean("error");
        long timestamp = data.optLong("time");
        long age = System.currentTimeMillis() - timestamp;
        valid = valid && timestamp > 0 && age >= 0;
        long lifetime = live ? 300000L : 3600000L;
        boolean stale = valid && age >= lifetime;
        // Inexact and local only. Never fetch authenticated reports in a receiver.
        if (id > 0 && valid && !stale) {
            alarm(c).set(AlarmManager.RTC, timestamp + lifetime, expiry(c,id));
        }
        String value = valid ? data.optString("total") : "—";
        String name = site == null ? "Escolher" : site.optString("name");
        String title = stale ? "Registro" : live ? "Ao vivo" : "Last Visits";
        String label = live ? "visitantes · 5 min" : period(cfg.optString("range"));
        Intent configure = new Intent(c, Configure.class).putExtra("id", id);
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        v.setOnClickPendingIntent(R.id.mw_site, click(c, configure, id));
        v.setOnClickPendingIntent(R.id.mw_root, click(c, site == null || launch == null ? configure : launch, id));
        v.setTextViewText(R.id.mw_site, name);
        // A launcher may reapply the same panel after resizing it.
        v.setTextViewTextSize(R.id.mw_site, android.util.TypedValue.COMPLEX_UNIT_SP, !mini && small ? 10 : 11);
        v.setTextViewText(R.id.mw_total, (mini ? (stale ? "◷ " : live ? "● " : "↳ ") : "") + value);
        v.setContentDescription(R.id.mw_total, title+" "+value+" "+label);
        JSONArray rows = data.optJSONArray("rows");
        if (mini && stale) {
            v.setViewVisibility(R.id.mw_leader, View.VISIBLE);
            v.setTextViewText(R.id.mw_leader, new SimpleDateFormat("dd/MM HH:mm", Locale.getDefault()).format(new Date(timestamp)));
        } else if (mini && live && valid && !stale && !data.optBoolean("partial") &&
                w >= 245 * scale && rows != null && rows.length() > 0) {
            JSONObject leader = rows.optJSONObject(0);
            v.setViewVisibility(R.id.mw_leader, View.VISIBLE);
            v.setTextViewText(R.id.mw_leader, leader.optString("flag")+" "+leader.optString("city")+" "+leader.optString("total"));
        }
        if (!mini) {
            v.setTextViewText(R.id.mw_title, (live && valid && !stale ? "● " : "") + title);
            if (small) {
                v.setTextViewTextSize(R.id.mw_title, 2, 12);
                v.setTextViewText(R.id.mw_title, stale ? "Registro" : live ? "Ao vivo" : (w > 175*scale ? "Last Visits" : "Visitas"));
            }
            v.setTextViewText(R.id.mw_period, label);
            String time = new SimpleDateFormat(age >= 86400000 ? "dd/MM HH:mm" : "HH:mm",
                Locale.getDefault()).format(new Date(timestamp));
            String status = site == null ? "Escolha o site" : !valid ? "Abrir para atualizar" :
                (stale ? "◷ " : "") + time + " ↻";
            v.removeAllViews(R.id.mw_rows);
            JSONArray points = data.optJSONArray("points");
            boolean chart = live && valid && !stale && points != null && points.length() > 1;
            boolean tallNarrow = small && h >= 185 * scale;
            boolean largeChart = chart && (tallNarrow || (!small && h >= 78 + 213 * scale));
            v.setViewVisibility(R.id.mw_plot, chart && !largeChart ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.mw_large_plot, largeChart ? View.VISIBLE : View.GONE);
            if (chart) v.setImageViewBitmap(largeChart ? R.id.mw_large_plot : R.id.mw_plot, plot(points));
            boolean table = live && !small && rows != null && rows.length() > 0 && valid && !stale;
            if (table) {
                v.setViewVisibility(R.id.mw_period, View.GONE);
                v.setTextViewText(R.id.mw_title, "Ao vivo · 5 min");
                v.setTextViewText(R.id.mw_total, value+" visitantes");
                v.setTextViewTextSize(R.id.mw_total, 2, 20);
            }
            float available = h - (largeChart ? 78 : 0) - (table ? 94 : 115)*scale;
            int slots = Math.min(6, (int)(available / (22*scale)));
            if (small) {
                v.setTextViewTextSize(R.id.mw_total, 2, 22);
                if (live && valid && !stale) {
                    v.setViewVisibility(R.id.mw_period, View.GONE);
                    if (tallNarrow) {
                        v.setTextViewText(R.id.mw_total, value+" visitantes");
                        v.setTextViewTextSize(R.id.mw_total,2,17);
                    }
                    slots = Math.min(4, (int)((h/scale - (largeChart ? 128 : 94)) / 22));
                } else if (!live) {
                    slots = Math.min(5, (int)((h/scale - 110) / 22));
                }
            }
            if (live && data.optBoolean("partial") && valid && !stale)
                status = (small ? "Parcial · " : "Visitas parciais · ")+status;
            if (small && live && valid && !stale) status = "5 min · "+status;
            if (valid && !stale && rows != null && rows.length() > 0 && slots > 0 &&
                    !(small && live && data.optBoolean("partial"))) {
                boolean header = table && slots >= 2;
                // Bound sparse tables independently of the launcher's vertical stretch.
                int lines = Math.min(slots,rows.length() + (header ? 1 : 0)
                    + (header && data.optJSONObject("sums") != null ? 1 : 0));
                float limit = lines * (small ? 32 : 48) * scale;
                float free = h - (live ? 98 : 118) * scale;
                if (android.os.Build.VERSION.SDK_INT >= 31 && free * (largeChart ? .69f : 1f) > limit) {
                    v.setViewLayoutHeight(R.id.mw_rows,limit,android.util.TypedValue.COMPLEX_UNIT_DIP);
                    if (largeChart) v.setViewLayoutHeight(R.id.mw_large_plot,
                        Math.max(0,free - 1.5f*limit),android.util.TypedValue.COMPLEX_UNIT_DIP);
                }
                if (header) {
                    row(c,v,"Visitas","Cel.","PC","Tab.","Total");
                    slots--;
                }
                for (int i=0; i<Math.min(slots, rows.length()); i++) {
                    JSONObject r = rows.optJSONObject(i);
                    String city = r.optString("flag")+" "+r.optString("city");
                    if (live && !header) row(c,v,city,null,null,null,r.optString("total","—"));
                    else if (live) {
                        row(c,v,city,r.optString("phone"),r.optString("desktop"),
                            r.optString("tablet"),r.optString("total","—"));
                    } else if (small) {
                        RemoteViews item = new RemoteViews(c.getPackageName(),R.layout.mw_visit);
                        item.setTextViewText(R.id.mw_city,city);
                        item.setTextViewText(R.id.mw_source,r.optString("source"));
                        item.setTextViewText(R.id.mw_date,day(r.optString("date")));
                        for (int cell : new int[]{R.id.mw_city,R.id.mw_source,R.id.mw_date})
                            item.setTextViewTextSize(cell,2,10);
                        v.addView(R.id.mw_rows,item);
                    } else row(c,v,city,r.optString("source"),day(r.optString("date")));
                }
                JSONObject sums = data.optJSONObject("sums");
                if (live && sums != null && header && slots > rows.length()) {
                    row(c,v,"Total",sums.optString("phone"),sums.optString("desktop"),
                        sums.optString("tablet"),sums.optString("total"));
                }
                int extra = data.optInt("cities") - Math.min(slots,rows.length());
                if (live && !data.optBoolean("partial") && extra > 0 && !small)
                    status = "+"+extra+(extra == 1 ? " cidade · " : " cidades · ")+status;
            }
            v.setTextViewText(R.id.mw_time, status);
        }
        return v;
    }
    static void row(Context c, RemoteViews parent, String... fields) {
        boolean visits = fields.length == 3;
        RemoteViews r = new RemoteViews(c.getPackageName(), visits ? R.layout.mw_visit : R.layout.mw_row);
        int[] ids = visits ? new int[]{R.id.mw_city,R.id.mw_source,R.id.mw_date}
            : new int[]{R.id.mw_city,R.id.mw_phone,R.id.mw_desktop,R.id.mw_tablet,R.id.mw_sum};
        for (int i=0; i<ids.length; i++) {
            if (fields[i] == null) r.setViewVisibility(ids[i], View.GONE);
            else r.setTextViewText(ids[i], fields[i]);
        }
        parent.addView(R.id.mw_rows,r);
    }
    static Bitmap plot(JSONArray points) {
        Bitmap b = Bitmap.createBitmap(360, 90, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(b);
        Path line = new Path();
        if (points.length() < 2) return b;
        double min = Double.POSITIVE_INFINITY, max = 0;
        for (int i=0;i<points.length();i++) {
            double value = points.optJSONArray(i).optDouble(1);
            min = Math.min(min,value);
            max = Math.max(max,value);
        }
        long end = points.optJSONArray(points.length()-1).optLong(0);
        for (int i=0;i<points.length();i++) {
            JSONArray p = points.optJSONArray(i);
            float x = 350 - (end-p.optLong(0))*340f/300000;
            float y = min == max ? 45 : 80 - (float)(70*p.optDouble(1)/max);
            if (i==0) line.moveTo(x,y); else line.lineTo(x,y);
        }
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(0xffff6303);
        paint.setStrokeWidth(5);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeJoin(Paint.Join.BEVEL);
        canvas.drawPath(line,paint);
        return b;
    }
}
