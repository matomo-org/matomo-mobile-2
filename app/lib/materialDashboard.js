// GPL-3.0-or-later. Keep Matomo accounts, requests and tokens in Alloy.
var Alloy = require('alloy'), session = require('session'), reports = require('mobileReports');
var active, generation = 0;
var periods = ['today','yesterday','last7','last30'];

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
    var request, siteRequest, available = [], selected = 'last7', tab = 0;
    var current = active = {close:function () { layout.close(holder); }};
    var visible = false, seq = 0, token = String(++generation);
    var readyTimer;

    function cancel() {
        ++seq;
        if (request && request.abort) request.abort();
        request = null;
        if (siteRequest) siteRequest.abortRunningRequests();
        siteRequest = null;
        clearTimeout(readyTimer);
    }
    function hide() {
        if (!visible) return;
        visible = false;
        cancel();
        send('close',{key:token});
    }
    function valid() {
        return active === current && accounts.get(account.get('id')) && account.get('active') !== false;
    }
    function fetch() {
        if (!visible || !valid()) return;
        cancel();
        var version = seq;
        send('loading',{key:token,period:selected});
        request = reports.fetch(account,site,selected,function (error,data) {
            if (!visible || version !== seq || !valid()) return;
            send('result',{key:token,period:selected,error:!!error || !data,data:error ? null : data});
        });
    }
    function show() {
        if (active !== current || visible) return;
        if (!valid()) { current.close(); return; }
        if (session.getAccount() === account && session.getWebsite()) site = session.getWebsite();
        visible = true;
        fallback.hide();
        token = String(++generation);
        readyTimer = setTimeout(function () { if (visible) fallback.show(); },3000);
        send('open',{key:token,site:site.getName(),period:selected,tab:tab});
    }
    function pick() {
        if (siteRequest) return;
        var key = token;
        siteRequest = Alloy.createCollection('piwikWebsites');
        siteRequest.fetchWebsites('nb_visits',{
            account:account, params:{period:'day',date:'today',filter_limit:100},
            success:function (collection) {
                if (!visible || key !== token || !valid()) return;
                siteRequest = null;
                available = collection.models.slice(0,100);
                send('sites',{key:key,sites:available.map(function (s) { return s.getName(); })});
            },
            error:function () {
                if (!visible || key !== token) return;
                siteRequest = null;
                send('sites',{key:key,sites:[]});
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
        case 'ready': clearTimeout(readyTimer); fetch(); break;
        case 'refresh': fetch(); break;
        case 'period':
            if (periods.indexOf(e.value) >= 0) { selected = e.value; fetch(); }
            break;
        case 'sites': pick(); break;
        case 'choose':
            if (available[+e.value]) choose(available[+e.value],account);
            break;
        case 'browse': browse(account); break;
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
        Ti.App.removeEventListener('matomoReports',route);
        accounts.off('remove change:accessUrl change:username change:tokenAuth',invalidate);
        if (active === current) active = null;
    }
    holder.addEventListener('close',dispose);
    holder.addEventListener('blur',hide);
    holder.addEventListener('focus',show);
    fallback.addEventListener('click',function () { hide(); legacy(); });
    accounts.on('remove change:accessUrl change:username change:tokenAuth',invalidate);
    Ti.App.addEventListener('matomoReports',route);
    Ti.App.Properties.setString(selectionKey(account),String(site.getSiteId()));
    layout.open(holder);
    show();
};
