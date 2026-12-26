// Read-only Matomo dashboard. Keep credentials and raw visit records out of storage.
function count(n) {
    return /^\d+$/.test(String(n)) && Number.isSafeInteger(+n) ? +n : null;
}

function label(s) {
    return typeof s === 'string' ? s.replace(/[\x00-\x1f]/g, '').trim().slice(0, 100) : '';
}

function ranked(rows, field) {
    if (!Array.isArray(rows)) return [];
    return rows.filter(function (r) {
        return r && label(r.label) && count(r[field]) !== null;
    }).map(function (r) {
        return {label: label(r.label.split(/[?#]/)[0]), value: count(r[field])};
    }).sort(function (a,b) { return b.value - a.value; });
}

function liveData(counters, details, now) {
    var c = counters && counters[0] || {};
    var live = {visitors: count(c.visitors), phone: null, desktop: null, tablet: null, rows: []};
    if (!Array.isArray(details)) return live;
    var devices = {phone: 0, desktop: 0, tablet: 0, other: 0};
    details.forEach(function (r) {
        var t = r && count(r.lastActionTimestamp);
        if (!t || t <= now - 300 || t > now) return;
        var d = label(r.deviceType).toLowerCase();
        if (d === 'smartphone' || d === 'phablet') d = 'phone';
        if (['phone','tablet','desktop'].indexOf(d) < 0) d = 'other';
        devices[d]++;
        live.rows.push({time:t, city:label(r.city), country:/^[a-z]{2}$/i.test(r.countryCode) ?
            r.countryCode.toUpperCase() : '', device:d, source:r.referrerType === 'direct' ?
            'Direct' : label(r.referrerTypeName)});
    });
    live.rows.sort(function (a,b) { return b.time - a.time; });
    // Counts by device describe visits, not unique people.
    if (live.rows.length === count(c.visits) && details.length <= 100) {
        Object.keys(devices).forEach(function (k) { live[k] = devices[k]; });
    }
    return live;
}

function query(params) {
    return Object.keys(params).map(function (k) {
        return k + '=' + encodeURIComponent(params[k]);
    }).join('&');
}

exports.fetch = function (account, site, period, callback) {
    return load(account, site, period, callback, false);
};

exports.fetchLive = function (account, site, callback) {
    return load(account, site, 'today', callback, true);
};

function load(account, site, period, callback, liveOnly) {
    var id = site.getSiteId(), token = account.get('tokenAuth'), url = account.get('accessUrl');
    var days = {today:1, yesterday:1, last7:7, last30:30}[period];
    var stopped = false, client;
    function finish(error, data) {
        if (stopped) return;
        stopped = true;
        callback(error, data);
    }
    function fail() { finish(new Error('Could not load Matomo reports.')); }
    function request(urls, success, failure) {
        try {
            var body = query({module:'API', method:'API.getBulkRequest', format:'JSON', token_auth:token});
            urls.forEach(function (p) {
                p.idSite = id;
                p.format = 'JSON';
                body += '&urls%5B%5D=' + encodeURIComponent(query(p));
            });
            var http = Ti.Network.createHTTPClient({timeout:20000, autoRedirect:false, validatesSecureCertificate:true});
            client = http;
            http.onerror = function () { if (!stopped && client === http) failure(); };
            http.onload = function () {
                if (stopped || client !== http) return;
                var rows;
                try { rows = JSON.parse(http.responseText); } catch (_) { return failure(); }
                if (http.status !== 200 || !Array.isArray(rows) || rows.length !== urls.length ||
                    account.get('tokenAuth') !== token || account.get('accessUrl') !== url ||
                    account.get('active') === false || site.getSiteId() !== id) return failure();
                success(rows);
            };
            http.open('POST', url);
            http.setRequestHeader('Content-Type','application/x-www-form-urlencoded');
            http.send(body);
        } catch (_) { failure(); }
    }
    if (!Number.isInteger(days) || !count(id) || !token || !/^https:\/\//i.test(url) ||
        account.get('active') === false) return fail();
    var handle = {abort:function () { stopped = true; if (client) client.abort(); }};
    var liveQueries = [
        {method:'Live.getCounters', lastMinutes:5},
        {method:'Live.getLastVisitsDetails', minTimestamp:Math.floor(Date.now()/1000)-300,
            filter_limit:101, doNotFetchActions:1, language:'en'}
    ];
    if (liveOnly) {
        request(liveQueries, function (r) {
            var live = liveData(r[0], r[1], Math.floor(Date.now()/1000));
            if (live.visitors === null) return fail();
            finish(null, live);
        }, fail);
        return handle;
    }
    function report(method) {
        return {method:method, date:period, period:days === 1 ? 'day' : 'range'};
    }
    var pages = report('Actions.getPageUrls');
    pages.flat = 1;
    pages.filter_limit = 10;
    pages.filter_sort_column = 'nb_hits';
    var offset = period === 'yesterday' ? 1 : 0;
    var length = days === 1 ? 7 : days;
    var span = Math.max(length, days * 2) + offset;
    request([report('VisitsSummary.get'), report('Actions.get'), pages, report('Referrers.getReferrerType'),
        liveQueries[0], liveQueries[1],
        {method:'VisitsSummary.get', period:'day', date:'last'+span, columns:'nb_uniq_visitors'}
    ], function (r) {
        if (!r[0] || count(r[0].nb_visits) === null) return fail();
        var data = {visitors:count(r[0].nb_uniq_visitors), visits:count(r[0].nb_visits),
            views:count(r[1] && r[1].nb_pageviews), change:null, series:[],
            pages:ranked(r[2],'nb_hits'), channels:ranked(r[3],'nb_visits'),
            live:liveData(r[4],r[5],Math.floor(Date.now()/1000))};
        // Date keys are generated in the site's timezone, even across DST changes.
        var dates = Object.keys(r[6] || {}).filter(function (k) { return /^\d{4}-\d\d-\d\d$/.test(k); }).sort();
        function unique(date) { return count(r[6][date] && r[6][date].nb_uniq_visitors); }
        function done() { finish(null, data); }
        function compare(previous) {
            if (previous && data.visitors !== null) data.change = (data.visitors - previous) * 100 / previous;
            done();
        }
        if (dates.length !== span) return done();
        if (offset) dates.pop();
        var points = dates.slice(-length).map(unique);
        if (points.indexOf(null) < 0) data.series = points;
        if (days === 1) return compare(unique(dates[dates.length-2]));
        if (data.visitors === null) return done();
        // Never sum daily uniques. Ask Matomo for a distinct count over the preceding range.
        request([{method:'VisitsSummary.get',period:'range',date:dates[0]+','+dates[days-1]}],
            function (prev) { compare(count(prev[0] && prev[0].nb_uniq_visitors)); }, done);
    }, fail);
    return handle;
}
