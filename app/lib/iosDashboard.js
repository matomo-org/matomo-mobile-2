// Only presentation data crosses into Swift. Alloy retains authentication and models.
var session = require('session');
var reports = require('mobileReports');
var periods = ['today', 'yesterday', 'last7', 'last30'];

exports.open = function (Alloy) {
    var layout = require('layout');
    var window = Ti.UI.createWindow({navBarHidden: true, backgroundColor: '#ffffff',
        title: 'Matomo', hidesBackButton: true});
    var fallback = Ti.UI.createButton({title: require('L')('General_Reports'), color: '#006F73', height: 48});
    window.add(fallback);
    var state = {period: 'last7', name: '', sites: [], busy: false};
    var current, generation = 0, timer, active = false, visible = false, live = false;
    var sites = [], siteRequest, siteGeneration = 0;

    function send() {
        Ti.App.fireEvent('matomoDashboard', {anchor: window, json: JSON.stringify(state)});
    }
    function cancel() {
        generation++;
        if (current && current.abort) current.abort();
        current = null;
        state.busy = false;
    }
    function refresh() {
        var site = session.getWebsite(), account = session.getAccount();
        if (!active || !visible || !site || !account || state.busy) return;
        var request = ++generation;
        state.busy = true;
        state.failed = false;
        send();
        function finish(error, data) {
            if (request !== generation || site !== session.getWebsite() || account !== session.getAccount()) return;
            state.busy = false;
            state.failed = !!error || !data;
            if (!state.failed) {
                state.report = data;
                state.updated = Date.now() / 1000;
            }
            current = null;
            send();
        }
        try {
            current = reports.fetch(account, site, state.period, finish);
        } catch (_) { finish(true); }
    }
    function changeSite() {
        cancel();
        siteGeneration++;
        sites = [];
        var site = session.getWebsite(), account = session.getAccount();
        state = {name: site ? String(site.getName()) : '', period: state.period, sites: [],
            selected: site ? String(site.getSiteId()) : '', busy: false};
        if (account && site) {
            Ti.App.Properties.setString('ios.lastSite.' + account.id, state.selected);
        }
        if (visible) send();
        refresh();
    }
    function listSites() {
        var account = session.getAccount();
        if (!account) return accounts();
        var request = ++siteGeneration;
        state.listing = true;
        state.siteError = false;
        send();
        siteRequest = Alloy.createCollection('piwikWebsites');
        siteRequest.fetchWebsites('nb_visits', {
            account: account, params: {period: 'day', date: 'today', filter_limit: -1},
            success: function (collection) {
                if (request !== siteGeneration || account !== session.getAccount()) return;
                sites = collection.models.slice();
                state.sites = sites.map(function (site) {
                    return {id: String(site.getSiteId()), name: String(site.getName())};
                });
                state.listing = false;
                send();
            },
            error: function () {
                if (request !== siteGeneration) return;
                state.listing = false;
                state.siteError = true;
                send();
            }
        });
    }
    function accounts() {
        var picker = Alloy.createController('accounts_selector');
        picker.on('accountChosen', function (account) {
            picker.close();
            session.resetSegment();
            session.setWebsite(null, null);
            require('account').selectWebsite(account, function (site, owner) {
                session.setWebsite(site, owner);
            });
        });
        picker.open();
    }
    function classic() {
        if (!session.getWebsite()) return accounts();
        Alloy.createController('report_composite').open();
    }
    function action(event) {
        var value = event.value;
        switch (event.action) {
            case 'refresh': refresh(); break;
            case 'live': live = value === '1'; if (live) refresh(); break;
            case 'period':
                if (periods.indexOf(value) < 0 || state.period === value) return;
                cancel();
                state.period = value;
                state.report = null;
                state.updated = null;
                refresh();
                break;
            case 'sites': listSites(); break;
            case 'select':
                var target = sites.filter(function (s) { return String(s.getSiteId()) === value; })[0];
                if (!target) return;
                session.resetSegment();
                session.setWebsite(target, session.getAccount());
                break;
            case 'accounts': accounts(); break;
            case 'classic': classic(); break;
            case 'settings': Alloy.createController('settings').open(); break;
            case 'chooser':
                require('commands/openWebsiteChooser').execute(function (e) {
                    session.resetSegment();
                    session.setWebsite(e.site, e.account);
                });
                break;
        }
    }
    function pause() { active = false; cancel(); clearInterval(timer); }
    function resume() {
        active = true;
        clearInterval(timer);
        timer = setInterval(function () { if (live && visible) refresh(); }, 60000);
        if (visible) refresh();
    }
    function focus() {
        visible = true;
        send();
        if (!state.updated || Date.now() / 1000 - state.updated > 60) refresh();
    }
    window.addEventListener('open', focus);
    window.addEventListener('focus', focus);
    window.addEventListener('blur', function () { visible = false; cancel(); });
    window.addEventListener('close', function () {
        pause();
        siteGeneration++;
        session.off('websiteChanged', changeSite);
        Ti.App.removeEventListener('matomoAction', action);
        Ti.App.removeEventListener('pause', pause);
        Ti.App.removeEventListener('resume', resume);
        Ti.App.fireEvent('matomoDashboard', {json: 'close'});
    });
    fallback.addEventListener('click', classic);
    Ti.App.addEventListener('matomoAction', action);
    Ti.App.addEventListener('pause', pause);
    Ti.App.addEventListener('resume', resume);
    session.on('websiteChanged', changeSite);
    changeSite();
    resume();
    layout.open(window, false);
    layout.startRecordingWindows();
    layout.dashboardRoot = window;
};
