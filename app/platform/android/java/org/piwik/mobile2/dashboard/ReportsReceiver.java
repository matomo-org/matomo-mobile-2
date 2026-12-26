package org.piwik.mobile2.dashboard;

import android.app.Activity;
import android.content.*;
import java.lang.ref.WeakReference;
import org.appcelerator.kroll.KrollDict;
import org.appcelerator.titanium.TiApplication;
import org.json.*;

// Explicit, non-exported broadcasts. No account or report files on disk.
public final class ReportsReceiver extends BroadcastReceiver {
    private static WeakReference<Dashboard> current = new WeakReference<>(null);

    static void dispatch(String key, int tab, String action, String value) {
        KrollDict event = new KrollDict();
        event.put("key",key);
        event.put("tab",tab);
        event.put("action",action);
        event.put("value",value);
        TiApplication.getInstance().fireAppEvent("matomoReports",event);
    }

    @Override public void onReceive(Context context, Intent intent) {
        String prefix = context.getPackageName()+".reports.";
        if (intent.getAction()==null || !intent.getAction().startsWith(prefix)) return;
        String action = intent.getAction().substring(prefix.length());
        try {
            JSONObject payload = new JSONObject(intent.getStringExtra("payload"));
            Dashboard dashboard = current.get();
            if ("open".equals(action)) {
                Activity host = TiApplication.getAppCurrentActivity();
                if (host == null || host.isFinishing() || host.isDestroyed()) return;
                if (dashboard != null) dashboard.dismiss();
                dashboard = new Dashboard(host,payload);
                current = new WeakReference<>(dashboard);
                dashboard.show();
            } else if (dashboard != null && dashboard.key.equals(payload.getString("key"))) {
                dashboard.receive(action,payload);
            }
        } catch (JSONException ignored) {
            // Ignore malformed or obsolete messages. Never log the payload.
        }
    }
}
