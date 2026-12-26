// Only presentation data crosses into Swift. Alloy retains authentication and models.
var session = require('session');
var reports = require('mobileReports');
var preferences = require('mobilePreferences');
var starts = ['home', 'live', 'reports', 'visits'];
var intervals = [5, 10, 15, 30, 45, 60, 90, 120];
var periods = ['today', 'yesterday', 'last7', 'last30'];

exports.open = function (Alloy) {
    var layout = require('layout');
    var window = Ti.UI.createWindow({navBarHidden: true, backgroundColor: '#ffffff',
        title: 'Matomo', hidesBackButton: true});
    var fallback = Ti.UI.createButton({title: require('L')('General_Reports'), color: '#006F73', height: 48});
    window.add(fallback);
    var state = {period: 'last7', name: '', sites: [], busy: false};
    var start = preferences.getStart(), seconds = preferences.getSeconds();
    var pendingLog = start === 'visits', ready = false, polling = false;
    var current, generation = 0, timer, active = false, visible = false, live = start === 'live';
    var sites = [], siteRequest, siteGeneration = 0;

    function send() {
        state.start = start;
        state.seconds = seconds;
        Ti.App.fireEvent('matomoDashboard', {anchor: window, json: JSON.stringify(state)});
    }
    function stopTimer() {
        if (timer != null) clearTimeout(timer);
        timer = null;
    }
    // Only schedule the next poll after the current request completes.
    function schedule() {
        stopTimer();
        if (live && visible && active && !state.busy && session.getWebsite() && session.getAccount()) {
            timer = setTimeout(function () {
                if (live) refresh(true);
            }, seconds * 1000);
        }
    }
    function refreshIfNeeded() {
        if (pendingLog) {
            if (ready && visible && active) {
                pendingLog = false;
                if (session.getWebsite() && session.getAccount()) return visitorLog();
            } else return;
        }
        var stamp = live ? state.liveUpdated : state.updated;
        if (!stamp || Date.now() / 1000 - stamp >= (live ? seconds : 60)) refresh(live && !!state.report);
        else schedule();
    }
    function cancel() {
        stopTimer();
        if ((!visible || !active) && state.catalogBusy) clearCatalog();
        polling = false;
        generation++;
        if (current && current.abort) current.abort();
        current = null;
        state.busy = false;
    }
    function refresh(liveOnly) {
        var site = session.getWebsite(), account = session.getAccount();
        if (!active || !visible || !site || !account || state.busy) return;
        stopTimer();
        var request = ++generation;
        state.busy = true;
        polling = !!liveOnly;
        if (!liveOnly) state.failed = false;
        state.liveFailed = false;
        send();
        function finish(error, data) {
            if (request !== generation || site !== session.getWebsite() || account !== session.getAccount()) return;
            state.busy = false;
            polling = false;
            state.liveFailed = !!error || !data;
            if (!liveOnly) state.failed = state.liveFailed;
            if (!state.liveFailed) {
                state.liveUpdated = Date.now() / 1000;
                if (liveOnly) {
                    state.pulse = data;
                } else {
                    state.pulse = null;
                    state.report = data;
                    state.updated = state.liveUpdated;
                }
            }
            current = null;
            send();
            schedule();
        }
        try {
            current = liveOnly ? reports.fetchLive(account, site, finish) :
                reports.fetch(account, site, state.period, finish);
        } catch (_) { finish(true); }
    }
    var provider, selectedReport;
    var browsing = start === 'reports', metadata, revision = 0;
    var destinations = Object.create(null);

    function clearCatalog() {
        revision++;
        destinations = Object.create(null);
        if (metadata) {
            metadata.off('reset', catalogReady);
            metadata.off('error', catalogFailed);
            metadata.abortRunningRequests();
            metadata = null;
        }
        state.catalog = null;
        state.catalogBusy = state.catalogError = false;
    }
    function catalogFailed(collection) {
        if (collection !== metadata) return;
        clearCatalog();
        state.catalogError = true;
        send();
    }
    // Plugin labels can contain links. Keep raw category keys on the Alloy side.
    function catalogLabel(text) {
        var account = session.getAccount();
        var token = account && account.get && account.get('tokenAuth');
        if (token) text = text.split(token).join('[redacted]');
        return text.replace(/(https?:\/\/)[^/\s@]+@/gi, '$1')
            .replace(/([\w/])\?[^\s]*|((?:https?:\/\/|\/)[^\s?#]*)[?#][^\s]*/gi, '$1$2')
            .replace(/(?:token_auth|tokenAuth|password)\s*[:=]\s*[^\s&]+/gi, '[redacted]');
    }
    function catalogReady(collection) {
        if (collection !== metadata || !state.catalogBusy) return;
        var groups = [], categories = Object.create(null);
        collection.models.forEach(function (item, index) {
            var module = item.getModule(), name = item.getReportName();
            if (!module || module === 'API' || module === 'MultiSites' || !item.getAction() ||
                typeof name !== 'string' || !name.trim()) return;
            var category = item.get('category');
            var title = typeof category === 'string' && category ? category : '';
            var id = revision + '-' + index;
            if (!categories[title]) {
                var group = {id: 'g' + id, title: catalogLabel(title) || require('L')('General_Reports'), items: []};
                categories[title] = group;
                groups.push(group);
                group.canOpen = true;
                destinations[group.id] = {title: group.title, models: [],
                    legacy: title ? {reportCategory: title} : {}};
            }
            name = catalogLabel(name);
            categories[title].items.push({id: id, title: name});
            destinations[categories[title].id].models.push(item);
            destinations[id] = {title: name, models: [item], legacy: {report: item}};
        });
        state.catalog = groups;
        state.catalogBusy = false;
        send();
    }
    function loadCatalog(force) {
        var account = session.getAccount(), site = session.getWebsite();
        if (!browsing || !visible || !active || !account || !site || state.catalogBusy ||
            (!force && (state.catalog || state.catalogError))) return;
        clearCatalog();
        state.catalogBusy = true;
        send();
        try {
            metadata = Alloy.createCollection('piwikReports');
            metadata.on('reset', catalogReady);
            metadata.on('error', catalogFailed);
            metadata.fetchAllReports(account, site);
        } catch (_) { catalogFailed(metadata); }
    }
    function openReport(id) {
        var target = destinations[id];
        if (!target || !visible || !active || !browsing || !session.getWebsite() || !session.getAccount()) return;
        if (provider) return;
        selectedReport = target;
        var instance = require('nativeReports').create(session, function (detail) {
            if (provider !== instance) return;
            state.detail = detail;
            if (detail === null) disposeReport();
            if (visible && active) send();
        });
        provider = instance;
        instance.open(target.title, target.models.slice());
    }
    function disposeReport() {
        var previous = provider;
        provider = selectedReport = null;
        state.detail = null;
        state.filterFailed = false;
        if (previous) previous.dispose();
    }
    function reportAction(name, value) {
        if (!provider || !visible || !active || !browsing) return;
        if (name === 'detailDate' || name === 'detailSegment') {
            state.filterFailed = false;
            if (!require('reportFilters').open(session, name)) {
                state.filterFailed = true;
                send();
            }
            return;
        }
        if (name !== 'detailAdvanced') {
            provider.action(name, value || '');
            return;
        }
        var target = selectedReport.legacy;
        var controller = 'report_composite';
        if (target.report) controller = target.report.hasDimension() ?
            'report_with_dimension' : 'report_without_dimension';
        Alloy.createController(controller, target).open();
    }
    function changeSite() {
        disposeReport();
        clearCatalog();
        cancel();
        siteGeneration++;
        sites = [];
        var site = session.getWebsite(), account = session.getAccount();
        state = {detail: null, name: site ? String(site.getName()) : '', period: state.period, sites: [],
            siteRevision: siteGeneration, selected: site ? String(site.getSiteId()) : '', busy: false};
        if (account && site) {
            Ti.App.Properties.setString('ios.lastSite.' + account.id, state.selected);
        }
        if (visible) send();
        loadCatalog();
        refreshIfNeeded();
    }
    function listSites() {
        var account = session.getAccount();
        if (!account || !session.getWebsite() || state.listing) return;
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
    function visitorLog() {
        if (!visible || !active || !session.getWebsite() || !session.getAccount()) return;
        visible = false;
        cancel();
        Alloy.createController('visitor_log').open();
    }
    function action(event) {
        var value = event.value;
        switch (event.action) {
            case 'detailClose': case 'detailBack': case 'detailRetry':
            case 'detailMetric': case 'detailChild': case 'detailMore':
            case 'detailGraph': case 'detailGraphMetric':
            case 'detailDate': case 'detailSegment': case 'detailAdvanced':
                reportAction(event.action, value);
                break;
            case 'catalog':
                browsing = value === '1';
                if (!browsing && provider) provider.close();
                loadCatalog();
                break;
            case 'retryCatalog': loadCatalog(true); break;
            case 'report': openReport(value); break;
            case 'realTime':
                if (visible && active && session.getWebsite() && session.getAccount())
                    Alloy.createController('live_visitors').open();
                break;
            case 'refresh': refresh(); loadCatalog(true); break;
            case 'ready':
                ready = true;
                if (pendingLog) refreshIfNeeded();
                break;
            case 'visits': visitorLog(); break;
            case 'seconds':
                if (intervals.indexOf(Number(value)) < 0 || seconds === Number(value)) return;
                if (!preferences.setSeconds(Number(value))) return;
                seconds = preferences.getSeconds();
                schedule();
                send();
                break;
            case 'start':
                if (starts.indexOf(value) < 0 || start === value) return;
                if (!preferences.setStart(value)) return;
                start = preferences.getStart();
                send();
                break;
            case 'live':
                if (live === (value === '1')) return;
                live = value === '1';
                if (live) refreshIfNeeded();
                else {
                    stopTimer();
                    if (polling) { cancel(); send(); }
                    if (!state.report && !state.failed) refresh();
                }
                break;
            case 'period':
                if (periods.indexOf(value) < 0 || state.period === value) return;
                cancel();
                state.period = value;
                state.report = null;
                state.updated = state.liveUpdated = null;
                state.pulse = null;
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
    function pause() { active = false; cancel(); }
    function resume() {
        if (active) return;
        active = true;
        if (visible) { send(); refreshIfNeeded(); loadCatalog(); }
    }
    function focus() {
        if (visible) return;
        visible = true;
        send();
        loadCatalog();
        refreshIfNeeded();
    }
    window.addEventListener('open', focus);
    window.addEventListener('focus', focus);
    window.addEventListener('blur', function () { visible = false; cancel(); });
    window.addEventListener('close', function () {
        pause();
        disposeReport();
        clearCatalog();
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
