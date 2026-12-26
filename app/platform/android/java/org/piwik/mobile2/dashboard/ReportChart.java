package org.piwik.mobile2.dashboard;

import android.graphics.*;
import android.view.*;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Toast;
import org.json.*;
import org.piwik.mobile2.R;
import java.util.*;
import java.text.SimpleDateFormat;

final class ReportChart extends View {
    static final int[] PALETTE={0xff01b4b8,0xffff6303,0xff5362b2,0xfff6bf4d,0xff98a7be,0xff965db7,0xff528d64};
    enum Kind { SERIES, CHANNELS, WORLD }
    final Dashboard ui;
    final Kind kind;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final JSONArray values;
    private final String[] dates;
    private int point=-1;
    private static float[] land;
    private final long count;
    private final boolean dark;
    ReportChart(Dashboard ui, Kind kind, JSONArray values, long count) {
        super(ui.context);
        this.ui=ui;
        this.kind=kind;
        this.values=values;
        this.count=count;
        this.dark=ui.dark;
        dates=new String[values.length()];
        if (kind==Kind.WORLD && land==null) {
            try (Scanner reader=new Scanner(getResources().openRawResource(R.raw.mr_world),"UTF-8")) {
                String[] raw=reader.useDelimiter("\\A").next().trim().split(" +");
                land=new float[raw.length];
                for(int i=0;i<raw.length;i++) land[i]=Float.parseFloat(raw[i]);
            }
        }
        if(kind==Kind.SERIES) {
            Calendar day=Calendar.getInstance();
            if ("yesterday".equals(ui.period)) day.add(Calendar.DATE,-1);
            SimpleDateFormat format=new SimpleDateFormat("dd MMM",Dashboard.LOCALE);
            for(int i=dates.length-1;i>=0;i--) {
                dates[i]=format.format(day.getTime());
                day.add(Calendar.DATE,-1);
            }
            setFocusable(true);
            setContentDescription("Gráfico de visitantes únicos por dia, "+dates.length+" dias. De "+
                dates[0]+" a "+dates[dates.length-1]+". Ative para consultar os valores.");
            setOnClickListener(v->select((point+1)%values.length()));
        }
    }
    private void select(int i) {
        point=Math.max(0,Math.min(values.length()-1,i));
        String description="Dia "+(point+1)+" de "+dates.length+", "+dates[point]+" · "+
            Dashboard.number(values.optLong(point))+" visitantes únicos";
        setContentDescription(description);
        announceForAccessibility(description);
        invalidate();
    }
    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        if(kind!=Kind.SERIES) return;
        info.setScrollable(true);
        if(point>0) info.addAction(new AccessibilityNodeInfo.AccessibilityAction(
            AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD,"Dia anterior"));
        if(point<dates.length-1) info.addAction(new AccessibilityNodeInfo.AccessibilityAction(
            AccessibilityNodeInfo.ACTION_SCROLL_FORWARD,"Próximo dia"));
    }
    @Override public boolean performAccessibilityAction(int action,android.os.Bundle args) {
        if(kind==Kind.SERIES) {
            if(action==AccessibilityNodeInfo.ACTION_SCROLL_FORWARD && point<dates.length-1) {
                select(point+1);return true;
            }
            if(action==AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD && point>0) {
                select(point-1);return true;
            }
        }
        return super.performAccessibilityAction(action,args);
    }
    @Override public boolean onTouchEvent(MotionEvent event) {
        if(kind!=Kind.SERIES) return super.onTouchEvent(event);
        if(event.getAction()==MotionEvent.ACTION_UP) {
            point=Math.round((values.length()-1)*event.getX()/Math.max(1,getWidth()))-1;
            performClick();
        }
        return true;
    }
    @Override public boolean onKeyDown(int key, KeyEvent event) {
        if(kind==Kind.SERIES && (key==KeyEvent.KEYCODE_DPAD_LEFT || key==KeyEvent.KEYCODE_DPAD_RIGHT)) {
            select(point+(key==KeyEvent.KEYCODE_DPAD_RIGHT?1:-1)); return true;
        }
        return super.onKeyDown(key,event);
    }
    private float d(float v) { return v*getResources().getDisplayMetrics().density; }
    private void text(Canvas c,String s,float x,float y,float sp,int color,Paint.Align align,boolean bold) {
        p.setStyle(Paint.Style.FILL);p.setColor(color);p.setTextAlign(align);
        p.setTextSize(android.util.TypedValue.applyDimension(2,sp,getResources().getDisplayMetrics()));
        p.setTypeface(bold?Typeface.DEFAULT_BOLD:Typeface.DEFAULT);
        c.drawText(s,x,y,p);
    }
    @Override protected void onDraw(Canvas c) {
        float w=getWidth(),h=getHeight();
        if(kind==Kind.WORLD) {
            p.setColor(dark?0xff41858e:0xff69aaaa);p.setStyle(Paint.Style.FILL);
            for(int i=0;i<land.length-1;i+=2) c.drawCircle(w*land[i]/360,h*land[i+1]/150,w/285,p);
            // Only place markers for actual coordinates, never infer them from names or IPs.
            for(int i=0;i<values.length();i++) {
                JSONObject v=values.optJSONObject(i);
                double lat=v.optDouble("latitude"),lon=v.optDouble("longitude");
                if(!(Math.abs(lat)<=90 && Math.abs(lon)<=180)) continue;
                float x=(float)(lon+179)*w/360,y=(float)(5+(78-lat)*4/3.85)*h/150;
                p.setColor(0x44ff6303);c.drawCircle(x,y,d(9),p);
                p.setColor(0xffff6303);c.drawCircle(x,y,d(4),p);
            }
        } else if(kind==Kind.CHANNELS) {
            float radius=Math.min(w,h)*.416f;
            RectF box=new RectF(w/2-radius,h/2-radius,w/2+radius,h/2+radius);
            p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(radius*.28f);
            p.setColor(ui.line);c.drawArc(box,0,360,false,p);
            float start=-90;
            for(int i=0;count>0 && i<values.length();i++) {
                float angle=360f*values.optJSONObject(i).optLong("value")/count;
                p.setColor(PALETTE[i%PALETTE.length]);
                if(angle>0) c.drawArc(box,start,angle-Math.min(.9f,angle*.1f),false,p);
                start+=angle;
            }
            String n=Dashboard.number(count);
            text(c,n,w/2,h/2,n.length()>7?19:28,ui.ink,Paint.Align.CENTER,true);
            text(c,"visitas",w/2,h/2+d(22),14,ui.muted,Paint.Align.CENTER,false);
        } else {
            int n=values.length();
            if(n<2) return;
            float bottom=h-d(30),top=d(22),step=(w-d(6))/(n-1);
            long min=Long.MAX_VALUE,max=0;
            for(int i=0;i<n;i++) {long value=values.optLong(i);min=Math.min(min,value);max=Math.max(max,value);}
            p.setStrokeWidth(d(1));p.setColor(ui.line);
            p.setPathEffect(new DashPathEffect(new float[]{d(3),d(4)},0));
            for(int i=0;i<4;i++) {
                float y=top+(bottom-top)*i/3;
                c.drawLine(0,y,w,y,p);
            }
            p.setPathEffect(null);
            Path curve=new Path();
            for(int i=0;i<n;i++) {
                float x=d(3)+i*step,y=max==min?(top+bottom)/2:bottom-(bottom-top)*values.optLong(i)/max;
                if(i==0) curve.moveTo(x,y); else curve.lineTo(x,y);
            }
            p.setStyle(Paint.Style.STROKE);p.setColor(0xffff6303);p.setStrokeWidth(d(3));p.setStrokeJoin(Paint.Join.ROUND);
            c.drawPath(curve,p);
            int labels=Math.max(2,Math.min(7,(int)(w/d(49))));
            for(int i=0;i<labels;i++) {
                int t=Math.round((float)i*(n-1)/(labels-1));
                text(c,i==labels-1?dates[t]:dates[t].substring(0,2),i==0?0:i==labels-1?w:t*step,
                    h-d(6),11,ui.muted,i==0?Paint.Align.LEFT:i==labels-1?Paint.Align.RIGHT:Paint.Align.CENTER,false);
            }
            if(point>=0) text(c,dates[point]+"  ·  "+Dashboard.number(values.optLong(point)),w/2,d(15),13,ui.ink,Paint.Align.CENTER,true);
        }
    }
}
