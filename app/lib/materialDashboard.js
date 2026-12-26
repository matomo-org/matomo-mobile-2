// GPL-3.0-or-later. Keep Matomo accounts, requests and tokens in Alloy.
var Alloy = require('alloy'), session = require('session'), reports = require('mobileReports');
var active, generation = 0;
var periods = ['today','yesterday','last7','last30'];
var preferences = require('mobilePreferences');
var screens = ['home', 'live', 'reports'];

function selectionKey(account) {
    return 'dashboard.lastSite.' + account.get('id');
}
exports.lastSite = function (account) {
    return Ti.App.Properties.getString(selectionKey(account), '');
};

function send(action, values) {
    var activity = Ti.Android.currentActivity;
    if (!activity) return;
    var intent = Ti.Android.createIntent({
        action: Ti.App.id + '.reports.' + action,
        packageName: Ti.App.id, className: Ti.App.id + '.dashboard.ReportsReceiver'
    });
    intent.putExtra('payload', JSON.stringify(values));
    activity.sendBroadcast(intent);
}

exports.open = function (site, account, legacy) {
    if (active) active.close();
    var layout = require('layout');
    var holder = Ti.UI.createView({backgroundColor:'#12192B',width:Ti.UI.FILL,height:Ti.UI.FILL});
    var fallback = Ti.UI.createButton({title:'Abrir relatórios',visible:false,height:'52dp'});
    holder.add(fallback);
    var accounts = Alloy.Collections.appAccounts;
    var start = preferences.getStart();
    var request, siteRequest, available = [], selected = 'last7', tab = Math.max(0, screens.indexOf(start));
    var paused = false, focused = false, ready = false, busy = false, loaded = false;
    var timer, lastLive = 0, first = true;
    var current = active = {close:function () { layout.close(holder); }};
    var visible = false, seq = 0, token = String(++generation);
    var readyTimer;

    function cancelReport() {
        clearTimeout(timer);
        ++seq;
        busy = false;
        if (request && request.abort) request.abort();
        request = null;
    }
    var metadata, catalogTimer, models = [];
    function stopCatalog() {
        clearTimeout(catalogTimer);
        var pending = metadata;
        metadata = null;
        if (pending) {
            pending.off('reset', catalogReady);
            pending.off('error', catalogError);
            pending.abortRunningRequests();
        }
    }
    function sameSession() {
        return visible && valid() && !paused && session.getAccount() === account && session.getWebsite() === site;
    }
    function catalogError() {
        stopCatalog();
        models = [];
        if (visible) send('catalogResult',{key:token,error:true});
    }
    function catalogReady() {
        if (!sameSession()) return catalogError();
        models = metadata.models.filter(function (model) {
            var module = model.getModule();
            return module && module !== 'API' && module !== 'MultiSites' && model.getAction();
        });
        stopCatalog();
        send('catalogResult',{key:token,items:models.map(function (model) {
            return {name:model.getReportName() || model.getAction(),category:model.get('category') || ''};
        })});
    }
    function catalog() {
        if (metadata) return;
        models = [];
        if (!sameSession()) return catalogError();
        try {
            metadata = Alloy.createCollection('piwikReports');
            metadata.on('reset', catalogReady);
            metadata.on('error', catalogError);
            catalogTimer = setTimeout(catalogError, 30000);
            metadata.fetchAllReports(account,site);
        } catch (error) {
            catalogError();
        }
    }
    var provider, selection, filtering = false, latestDetail;
    function disposeDetail() {
        var previous = provider;
        provider = selection = latestDetail = null;
        filtering = false;
        if (previous) previous.dispose();
    }
    function openDetail(target) {
        disposeDetail();
        selection = target;
        var instance = require('nativeReports').create(session, function (detail) {
            if (!instance || provider !== instance) return;
            if (detail === null) {
                if (visible && !filtering) send('detail',{key:token,detail:null});
                disposeDetail();
                return;
            }
            latestDetail = detail;
            if (sameSession() && !filtering) send('detail',{key:token,detail:detail});
        });
        provider = instance;
        instance.open(target.title,target.models);
    }
    function detailAction(action, value) {
        if (!provider || !sameSession()) return;
        var target = selection;
        if (action === 'detailAdvanced') {
            hide();
            if (target.category) {
                Alloy.createController('report_composite',{reportCategory:target.title}).open();
            } else {
                var model = target.models[0];
                Alloy.createController(model.hasDimension() ? 'report_with_dimension' : 'report_without_dimension',
                    {report:model}).open();
            }
        } else if (action === 'detailDate' || action === 'detailSegment') {
            filtering = true;
            hide();
            if (!require('reportFilters').open(session,action)) show();
        } else {
            provider.action(action,value || '');
        }
    }
    function restoreDetail() {
        if (!provider || paused || !ready) return;
        if (!sameSession() || selection.site !== site) {
            send('detail',{key:token,detail:null});
            disposeDetail();
            return;
        }
        filtering = false;
        send('detail',{key:token,detail:latestDetail || null});
    }
    function openReport(action, value) {
        if (!sameSession()) return catalogError();
        var model = models[value];
        if (action === 'liveVisitors') {
            hide();
            Alloy.createController('live_visitors').open();
            return;
        }
        if (!/^(0|[1-9][0-9]*)$/.test(value) || !model) return;
        var category = model.get('category');
        if (action === 'category' && !category) return;
        var group = action === 'category';
        openDetail({
            site:site, category:group, title:group ? category : model.getReportName() || model.getAction(),
            models:group ? models.filter(function (item) { return item.get('category') === category; }) : [model]
        });
    }
    function cancel() {
        if (metadata) catalogError();
        cancelReport();
        if (siteRequest) siteRequest.abortRunningRequests();
        siteRequest = null;
        clearTimeout(readyTimer);
    }
    function hide() {
        if (!visible) return;
        visible = false;
        if (!filtering) disposeDetail();
        models = [];
        cancel();
        send('close',{key:token});
    }
    function valid() {
        return active === current && accounts.get(account.get('id')) && account.get('active') !== false;
    }
    function canPoll() {
        return visible && ready && focused && !paused && tab === 1 && loaded && valid();
    }
    function schedule() {
        clearTimeout(timer);
        if (!canPoll() || busy) return;
        var elapsed = Math.max(0, Date.now() - lastLive);
        timer = setTimeout(function () {
            if (canPoll() && !busy) fetch(true);
        }, Math.max(0, preferences.getSeconds() * 1000 - elapsed));
    }
    function fetch(liveOnly) {
        if (!visible || paused || busy || !valid()) return;
        clearTimeout(timer);
        busy = true;
        var version = ++seq;
        function complete(error, data) {
            if (version !== seq || !visible || !valid()) return;
            busy = false;
            request = null;
            lastLive = Date.now();
            if (!liveOnly) loaded = !error && !!data;
            send(liveOnly ? 'liveResult' : 'result', {
                key:token, period:selected, error:!!error || !data, data:error ? null : data
            });
            schedule();
        }
        if (!liveOnly) {
            loaded = false;
            send('loading',{key:token,period:selected});
        }
        var handle = liveOnly ? reports.fetchLive(account,site,complete) :
            reports.fetch(account,site,selected,complete);
        if (busy && version === seq) request = handle;
    }
    function pause() {
        paused = true;
        clearTimeout(readyTimer);
        if (visible) cancel();
    }
    function resume() {
        if (!paused) return;
        paused = false;
        if (!visible || !valid()) return;
        restoreDetail();
        if (!ready) fallback.show();
        else if (!loaded) fetch();
        else schedule();
    }
    function visits() {
        if (!valid() || paused || session.getAccount() !== account || session.getWebsite() !== site) return false;
        hide();
        Alloy.createController('visitor_log').open();
        return true;
    }
    function settings() {
        return {key:token,seconds:preferences.getSeconds(),start:preferences.getStart()};
    }
    function show() {
        if (active !== current || visible) return;
        if (!valid()) { current.close(); return; }
        if (selection && (session.getAccount() !== account || session.getWebsite() !== selection.site)) disposeDetail();
        if (session.getAccount() === account && session.getWebsite()) site = session.getWebsite();
        if (first) {
            first = false;
            if (start === 'visits' && visits()) return;
        }
        ready = focused = loaded = false;
        visible = true;
        fallback.hide();
        token = String(++generation);
        if (!paused) readyTimer = setTimeout(function () { if (visible) fallback.show(); },3000);
        var state = settings();
        state.detail = null;
        state.site = site.getName();
        state.period = selected;
        state.tab = tab;
        send('open',state);
    }
    function pick() {
        if (siteRequest || paused) return;
        var key = token;
        siteRequest = Alloy.createCollection('piwikWebsites');
        siteRequest.fetchWebsites('nb_visits',{
            account:account, params:{period:'day',date:'today',filter_limit:100},
            success:function (collection) {
                if (!visible || key !== token || !valid()) return;
                siteRequest = null;
                available = collection.models.slice(0,100);
                var selectedIndex = available.map(function (s) { return String(s.getSiteId()); })
                    .indexOf(String(site.getSiteId()));
                send('sites',{key:key,selected:selectedIndex,sites:available.map(function (s) { return s.getName(); })});
            },
            error:function () {
                if (!visible || key !== token) return;
                siteRequest = null;
                available = [];
                send('sites',{key:key,selected:-1,sites:[]});
            }
        });
    }
    function choose(model, owner) {
        hide();
        account = owner;
        site = model;
        session.resetSegment();
        session.setWebsite(site,account);
        Ti.App.Properties.setString(selectionKey(account),String(site.getSiteId()));
        available = [];
        tab = 0;
        show();
    }
    function browse(owner) {
        hide();
        var picker = Alloy.createController('all_websites_dashboard',{enableGoBack:true});
        picker.on('websiteChosen',function (e) {
            account = e.account;
            site = e.site;
            session.resetSegment();
            session.setWebsite(site,account);
            Ti.App.Properties.setString(selectionKey(account),String(site.getSiteId()));
            picker.close();
        });
        picker.open();
    }
    function route(e) {
        if (!visible || e.key !== token || active !== current) return;
        if (typeof e.tab === 'number') tab = e.tab;
        switch(e.action) {
        case 'ready':
            if (ready) break;
            ready = true;
            clearTimeout(readyTimer);
            fallback.hide();
            restoreDetail();
            fetch();
            break;
        case 'focus': focused = e.value === 'yes'; schedule(); break;
        case 'tab': schedule(); break;
        case 'seconds':
            if (preferences.setSeconds(Number(e.value))) schedule();
            send('settings',settings());
            break;
        case 'start':
            preferences.setStart(e.value);
            send('settings',settings());
            break;
        case 'detailDate':
        case 'detailSegment':
        case 'detailAdvanced':
        case 'detailClose':
        case 'detailBack':
        case 'detailRetry':
        case 'detailGraph':
        case 'detailGraphMetric':
        case 'detailMetric':
        case 'detailChild':
        case 'detailMore': detailAction(e.action,e.value); break;
        case 'catalog': catalog(); break;
        case 'category':
        case 'report':
        case 'liveVisitors': openReport(e.action,e.value); break;
        case 'visits': visits(); break;
        case 'refresh': fetch(); break;
        case 'period':
            if (periods.indexOf(e.value) >= 0 && selected !== e.value) {
                cancelReport();
                selected = e.value;
                loaded = false;
                fetch();
            }
            break;
        case 'sites': pick(); break;
        case 'choose':
            if (available[+e.value]) choose(available[+e.value],account);
            break;
        case 'browse': browse(account); break;
        case 'preferences': hide(); Alloy.createController('settings').open(); break;
        case 'accounts':
            hide();
            var manager = Alloy.createController('accounts_selector');
            manager.on('accountChosen',function (owner) {
                browse(owner);
                manager.close();
            });
            manager.open();
            break;
        case 'legacy': hide(); legacy(); break;
        case 'back': browse(account); break;
        }
    }
    function invalidate(changed) {
        Ti.App.Properties.removeProperty(selectionKey(changed));
        if (changed === account) {
            hide();
            if (active === current) current.close();
        }
    }
    function dispose() {
        hide();
        disposeDetail();
        Ti.App.removeEventListener('matomoReports',route);
        Ti.App.removeEventListener('pause',pause);
        Ti.App.removeEventListener('resume',resume);
        accounts.off('remove change:accessUrl change:username change:tokenAuth',invalidate);
        if (active === current) active = null;
    }
    holder.addEventListener('close',dispose);
    holder.addEventListener('blur',hide);
    holder.addEventListener('focus',show);
    fallback.addEventListener('click',function () { hide(); legacy(); });
    accounts.on('remove change:accessUrl change:username change:tokenAuth',invalidate);
    Ti.App.addEventListener('matomoReports',route);
    Ti.App.addEventListener('pause',pause);
    Ti.App.addEventListener('resume',resume);
    Ti.App.Properties.setString(selectionKey(account),String(site.getSiteId()));
    layout.open(holder);
    show();
};
