// Only display fields cross the private app/widget boundary.
function text(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/^https?:\/\//i, '').split(/[?#]/)[0]
        .replace(/^[^/]*@/, '').replace(/[\x00-\x1f]/g, ' ').slice(0, 80);
}
function countryFlag(code) {
    if (typeof code !== 'string' || !/^[a-z]{2}$/i.test(code)) return '';
    return String.fromCodePoint.apply(null, code.toUpperCase().split('').map(function (c) {
        return c.charCodeAt(0) + 127397;
    }));
}
function count(value) {
    return /^\d+$/.test(String(value)) && Number.isSafeInteger(+value) ? +value : null;
}
function rows(list) {
    return list.slice(0, 5).map(function (v) {
        return {
            city: text(v.city) || '—',
            flag: countryFlag(v.countryCode),
            source: text(v.referrerName) || (v.referrerType === 'direct' ? 'Direto' : text(v.referrerTypeName)) || '—',
            date: /^\d{4}-\d\d-\d\d$/.test(v.serverDate) ? v.serverDate : ''
        };
    });
}
function samples(previous, now, n) {
    return (previous || []).filter(function (p) {
        return p[0] > now - 300000 && p[0] < now - 10000;
    }).concat([[now, n]]);
}
exports.rows = rows;
exports.samples = samples;
exports.count = count;

// A row is a visit, not a unique visitor. Never keep visitor IDs or actions.
function cities(visits, expected, now) {
    var groups = Object.create(null);
    var seen = 0;
    var incomplete = false;
    var totals = {phone:0, desktop:0, tablet:0, total:0};
    visits.forEach(function (v) {
        var stamp = count(v.lastActionTimestamp || v.serverTimestamp);
        if (!stamp || stamp < now - 300 || stamp > now) return;
        seen++;
        var city = text(v.city);
        var flag = countryFlag(v.countryCode);
        if (!city || !flag) { incomplete = true; return; }
        var key = flag + city;
        var group = groups[key] || (groups[key] = {
            city:city, flag:flag, phone:0, desktop:0, tablet:0, total:0
        });
        var device = (text(v.deviceTypeIcon).split('/').pop().replace(/\.png$/, '') ||
            text(v.deviceType)).toLowerCase();
        if (/^(smartphone|feature_phone|phablet|mobile)$/.test(device)) device = 'phone';
        if (['phone','desktop','tablet'].indexOf(device) < 0) {
            incomplete = true;
            return;
        }
        group[device]++;
        totals[device]++;
        group.total++;
        totals.total++;
    });
    var partial = incomplete || seen !== expected || visits.length >= 100;
    var sorted = Object.keys(groups).map(function (k) { return groups[k]; })
        .filter(function (g) { return g.total > 0; })
        .sort(function (a,b) { return b.total - a.total; });
    if (partial) sorted.forEach(function (g) { delete g.total; });
    return {rows:sorted.slice(0,4), partial:partial, sums:partial ? null : totals, cities:sorted.length};
}
exports.cities = cities;

exports.start = function (accounts) {
    var session = require('session');
    var query = require('alloy/sync/piwikapi').readWidgetReport;
    var dir = Ti.Filesystem.getFile(Ti.Filesystem.applicationDataDirectory, 'widgets');
    if (!dir.exists()) dir.createDirectory();
    function file(name) { return Ti.Filesystem.getFile(dir.nativePath, name); }
    function read(name) {
        try {
            var source = file(name);
            return source.exists() ? JSON.parse(source.read().text) : null;
        } catch (e) { return null; }
    }
    function notifyHost() {
        try {
            var activity = Ti.Android.currentActivity;
            if (activity) activity.sendBroadcast(Ti.Android.createIntent({
                packageName: Ti.App.id, className: Ti.App.id + '.widgets.Refresh',
                action: Ti.App.id + '.widgets.SYNC'
            }));
        } catch (e) {
            // Android can detach the activity before a report completes.
            // The next resume or provider update will read the private snapshot.
        }
    }
    var sites = read('sites') || {};
    var pending = {};
    function configs() {
        return (dir.getDirectoryListing() || []).filter(function (name) { return /^w\d+$/.test(name); });
    }
    function removeAccount(account) {
        Object.keys(sites).forEach(function (key) {
            if (String(sites[key].account) === String(account.get('id'))) delete sites[key];
        });
        reconcile();
    }
    function reconcile() {
        Object.keys(sites).forEach(function (key) {
            var a = accounts.get(sites[key].account);
            if (!a || !a.get('tokenAuth') || a.get('active') === false) delete sites[key];
        });
        file('sites').write(JSON.stringify(sites));
        configs().forEach(function (name) {
            var c = read(name);
            if (c && !sites[c.key]) {
                delete pending[name];
                file(name).deleteFile();
                file(name + '.data').deleteFile();
            }
        });
        notifyHost();
    }
    function remember(site) {
        var a = session.getAccount();
        if (!site || !a || !site.getSiteId() || a.get('id') == null) return;
        var key = a.get('id') + ':' + site.getSiteId();
        sites[key] = {account:a.get('id'), id:site.getSiteId(), name:text(site.getName())};
        reconcile();
        refresh();
    }
    function update(name) {
        var c = read(name);
        var site = c && sites[c.key];
        var account = site && accounts.get(site.account);
        if (!account || pending[name]) return;
        var attempt = pending[name] = {};
        var old = read(name + '.data');
        function finish(data) {
            if (pending[name] !== attempt) return;
            delete pending[name];
            var current = read(name);
            if (!current || current.rev !== c.rev || !sites[c.key]) return;
            data.rev = c.rev;
            data.time = Date.now();
            file(name + '.data').write(JSON.stringify(data));
            notifyHost();
        }
        function fail() { finish({error:true}); }
        var fallback = fail;
        setTimeout(function () { if (pending[name] === attempt) fallback(); }, 45000);
        if (c.live) {
            query(account, 'Live.getCounters', {idSite:site.id, lastMinutes:5}, function (result) {
                var n = count(result && result[0] && result[0].visitors);
                if (n === null) return fail();
                var now = Math.floor(Date.now()/1000);
                var data = {total:n, points:samples(old && old.rev === c.rev && old.points, Date.now(), n)};
                var expected = count(result[0].visits);
                if (expected === 0) return finish(data);
                fallback = function () { finish(Object.assign(data, {partial:true})); };
                query(account, 'Live.getLastVisitsDetails', {
                    idSite:site.id, minTimestamp:now-300, period:'range', date:'last2',
                    countVisitorsToFetch:100, filter_limit:100, doNotFetchActions:1
                }, function (visits) {
                    if (!Array.isArray(visits)) return fallback();
                    finish(Object.assign(data, cities(visits, expected, now)));
                }, fallback);
            }, fail);
        } else {
            var period = c.range === 'today' ? 'day' : 'range';
            var params = {idSite:site.id, period:period, date:c.range};
            query(account, 'VisitsSummary.getVisits', Object.assign({}, params), function (result) {
                var total = count(result && result.value);
                if (total === null) return fail();
                params.filter_limit = 5;
                params.doNotFetchActions = 1;
                query(account, 'Live.getLastVisitsDetails', params, function (visits) {
                    if (!Array.isArray(visits)) return fail();
                    finish({total:total, rows:rows(visits)});
                }, fail);
            }, fail);
        }
    }
    function refresh() { configs().forEach(update); }
    var timer;
    function resume() {
        clearInterval(timer);
        notifyHost();
        refresh();
        timer = setInterval(refresh, 60000);
    }
    accounts.on('remove destroy change:tokenAuth change:accessUrl change:username change:active', removeAccount);
    accounts.on('reset', reconcile);
    session.on('websiteChanged', remember);
    Ti.App.addEventListener('pause', function () { clearInterval(timer); });
    Ti.App.addEventListener('resume', resume);
    reconcile();
    resume();
};
