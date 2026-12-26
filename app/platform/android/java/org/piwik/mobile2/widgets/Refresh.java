package org.piwik.mobile2.widgets;

import android.appwidget.AppWidgetManager;
import android.content.*;

public final class Refresh extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent intent) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        for (Class<?> provider : new Class<?>[]{Live.class, Visits.class}) {
            for (int id : manager.getAppWidgetIds(new ComponentName(c, provider))) {
                Panel.render(c, manager, id);
            }
        }
    }
}
