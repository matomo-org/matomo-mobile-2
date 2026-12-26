package org.piwik.mobile2.widgets;

import android.app.*;
import android.appwidget.*;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;
import org.json.*;
import java.io.*;
import java.util.*;

public final class Configure extends Activity {
    private int id;
    private boolean live;
    private String key;
    private AppWidgetManager manager;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        id = getIntent().getIntExtra("id", -1);
        manager = AppWidgetManager.getInstance(this);
        AppWidgetProviderInfo info = manager.getAppWidgetInfo(id);
        if (info == null) { finish(); return; }
        live = info.provider.getClassName().equals(Live.class.getName());
        JSONObject sites = Panel.read(this, "sites");
        List<String> keys = new ArrayList<>();
        List<String> names = new ArrayList<>();
        for (Iterator<String> it=sites.keys(); it.hasNext();) {
            String k = it.next();
            JSONObject s = sites.optJSONObject(k);
            keys.add(k);
            names.add(s.optString("name")+" · conta "+s.optString("account")+" · site "+s.optString("id"));
        }
        if (keys.isEmpty()) {
            Toast.makeText(this, "Abra um site no Matomo e volte à seleção do widget.", Toast.LENGTH_LONG).show();
            openApp();
            return;
        }
        names.add("Abrir outro site no Matomo");
        new AlertDialog.Builder(this).setTitle("Escolher site")
            .setItems(names.toArray(new String[0]), (d,i) -> {
                if (i == keys.size()) { openApp(); return; }
                key = keys.get(i);
                if (live) save("today");
                else new AlertDialog.Builder(this).setTitle("Período das visitas")
                    .setItems(new String[]{"Hoje", "Intervalo de datas"}, (p,j) -> {
                        if (j == 0) save("today"); else pick(null);
                    }).setOnCancelListener(p -> finish()).show();
            }).setOnCancelListener(d -> finish()).show();
    }
    private void pick(String from) {
        Calendar now = Calendar.getInstance();
        DatePickerDialog dialog = new DatePickerDialog(this, (v,y,m,d) -> {
            String date = String.format(Locale.US,"%04d-%02d-%02d", y,m+1,d);
            if (from == null) pick(date);
            else if (date.compareTo(from) < 0) {
                Toast.makeText(this, "Escolha uma data final a partir de "+from, Toast.LENGTH_LONG).show();
                pick(from);
            } else save(from+","+date);
        },now.get(Calendar.YEAR),now.get(Calendar.MONTH),now.get(Calendar.DAY_OF_MONTH));
        dialog.setTitle(from == null ? "Data inicial" : "Data final");
        dialog.getDatePicker().setMaxDate(now.getTimeInMillis());
        dialog.setOnCancelListener(d -> finish());
        dialog.show();
    }
    private void save(String range) {
        try {
            JSONObject cfg = new JSONObject().put("live",live).put("range",range)
                .put("key",key).put("rev",UUID.randomUUID().toString());
            try (FileOutputStream out = new FileOutputStream(Panel.path(this,"w"+id))) {
                out.write(cfg.toString().getBytes("UTF-8"));
            }
            Panel.path(this,"w"+id+".data").delete();
            Panel.render(this,manager,id);
            openApp();
        } catch (IOException | JSONException e) {
            Toast.makeText(this, "Não foi possível salvar o widget.", Toast.LENGTH_LONG).show();
            finish();
        }
    }
    private void openApp() {
        Intent intent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (intent != null) startActivity(intent);
        finish();
    }
}
