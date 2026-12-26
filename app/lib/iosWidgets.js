// Only the foreground app authenticates. Never serialize models or raw API responses.
var periods = ['today', 'yesterday', 'last7', 'last30'];
var active = {}, timer, listening = false, pending = {}, generations = {};

function clean(value) {
    if (typeof value !== 'string' || /[:/?#@=&]|[a-f0-9]{32}/i.test(value)) return '';
    return value.replace(/[\x00-\x1f]/g, '').trim().slice(0, 80);
}

function count(value) {
    return /^\d+$/.test(String(value)) && Number(value) <= Number.MAX_SAFE_INTEGER ? Number(value) : null;
}

function visit(row) {
    var source = row.referrerType === 'direct' ? 'Direct' :
        clean(row.referrerName) || clean(row.referrerTypeName);
    return {city: clean(row.city), source: source, country: clean(row.countryCode),
        time: count(row.lastActionTimestamp)};
}

// A row represents a visit, never a unique visitor. Reject partial windows.
function cities(rows, expected, now) {
    if (!Array.isArray(rows) || expected === null || rows.length > 100) return [];
    var groups = {};
    for (var i = 0; i < rows.length; i++) {
        var row = rows[i], time = count(row.lastActionTimestamp);
        if (!time || time > now || now - time >= 300) continue;
        var device = String(row.deviceType).toLowerCase();
        if (device === 'smartphone' || device === 'phablet') device = 'phone';
        if (['phone', 'desktop', 'tablet'].indexOf(device) < 0) return [];
        var city = clean(row.city), country = clean(row.countryCode);
        var key = country + ':' + city;
        if (!groups[key]) groups[key] = {city: city, country: country, phone: 0, desktop: 0, tablet: 0, total: 0};
        groups[key][device]++;
        groups[key].total++;
    }
    var result = Object.keys(groups).map(function (key) { return groups[key]; });
    if (result.reduce(function (n, g) { return n + g.total; }, 0) !== expected) return [];
    return result.sort(function (a, b) { return b.total - a.total; });
}

function snapshot(name, response, previous, now) {
    var visitors = count(response[0] && response[0][0] && response[0][0].visitors);
    var points = (previous.points || []).filter(function (p) {
        return now - p.time < 300 && now > p.time;
    });
    if (visitors !== null) points.push({time: now, value: visitors});
    var reports = {};
    periods.forEach(function (period, i) {
        var rows = response[1 + i * 2], total = response[2 + i * 2];
        if (!Array.isArray(rows)) return;
        reports[period] = {rows: rows.slice(0, 5).map(visit),
            total: count(total && total.value !== undefined ? total.value : total)};
    });
    var counters = response[0] && response[0][0];
    var places = cities(response[9], count(counters && counters.visits), now);
    return {cityCount: places.length, places: places.slice(0, 4), name: clean(name), time: now, visitors: visitors, points: points.slice(-10), reports: reports};
}

function requests(idSite) {
    var urls = [{method: 'Live.getCounters', lastMinutes: 5}];
    periods.forEach(function (date, i) {
        var period = i < 2 ? 'day' : 'range';
        urls.push({method: 'Live.getLastVisitsDetails', period: period, date: date,
            filter_limit: 5, doNotFetchActions: 1});
        urls.push({method: 'VisitsSummary.getVisits', period: period, date: date});
    });
    urls.push({method: 'Live.getLastVisitsDetails', minTimestamp: Math.floor(Date.now()/1000) - 300,
        filter_limit: 101, doNotFetchActions: 1, language: 'en'});
    return urls.map(function (url) {
        url.idSite = idSite;
        url.format = 'JSON';
        return url;
    });
}

function file() {
    var root = Ti.Filesystem.directoryForSuite('group.org.piwik.mobile2.widgets');
    if (!root) throw new Error('App Group unavailable');
    return Ti.Filesystem.getFile(root, 'widgets.json');
}

function read(f) {
    return f.exists() ? JSON.parse(f.read().text) : {};
}

function refreshAll() {
    Object.keys(active).forEach(function (key) { refresh(active[key]); });
}

function refresh(item) {
    if (!item || pending[item.key]) return;
    try {
        var data = read(file());
        if (data[item.key] && Date.now()/1000 - data[item.key].time < 50) return;
        var token = item.account.get('tokenAuth');
        if (!token) return;
        var body = 'module=API&method=API.getBulkRequest&format=JSON&token_auth=' + encodeURIComponent(token);
        requests(item.site).forEach(function (params) {
            var query = Object.keys(params).map(function (key) {
                return key + '=' + encodeURIComponent(params[key]);
            }).join('&');
            body += '&urls%5B%5D=' + encodeURIComponent(query);
        });
        var request = Ti.Network.createHTTPClient({timeout: 20000, autoRedirect: false, validatesSecureCertificate: true});
        pending[item.key] = request;
        request.onerror = function () { delete pending[item.key]; };
        request.onload = function () {
            delete pending[item.key];
            if (generations[item.owner] !== item.generation || request.status !== 200) return;
            try {
                var response = JSON.parse(request.responseText);
                if (!Array.isArray(response)) return;
                var f = file(), latest = read(f);
                latest[item.key] = snapshot(item.name, response, latest[item.key] || {}, Math.floor(Date.now()/1000));
                f.write(JSON.stringify(latest));
                f.remoteBackup = false;
            } catch (_) { /* A failed widget update must not interrupt the dashboard. */ }
        };
        request.open('POST', item.account.get('accessUrl'));
        request.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded');
        request.send(body);
    } catch (_) { delete pending[item.key]; }
}

exports.clear = function (account) {
    var owner = String(account.get('id'));
    generations[owner] = (generations[owner] || 0) + 1;
    Object.keys(active).forEach(function (key) {
        if (active[key].owner === owner) delete active[key];
    });
    try {
        var f = file(), latest = read(f);
        Object.keys(latest).forEach(function (key) {
            if (key.indexOf(owner + ':') === 0) delete latest[key];
        });
        if (f.exists() && !f.write(JSON.stringify(latest))) f.deleteFile();
    } catch (_) { if (f && f.exists()) f.deleteFile(); }
};

exports.select = function (website, account) {
    if (!account) active = {};
    if (!website || !account || !website.getSiteId || !website.getName) return;
    var name = String(website.getName() || '').replace(/^https?:\/\/([^/?#]+).*$/i, '$1');
    var owner = String(account.get('id')), site = count(website.getSiteId());
    if (!site || !/^[a-z0-9_-]+$/i.test(owner) || account.get('id') == null ||
        !/^https:\/\//i.test(account.get('accessUrl')) || !clean(name) || account.get('active') === false) return;
    var item = {owner: owner, key: owner + ':' + site, name: name,
        site: site, account: account, generation: generations[owner]};
    active[item.key] = item;
    if (!listening) {
        listening = true;
        Ti.App.addEventListener('pause', function () { clearInterval(timer); timer = null; });
        Ti.App.addEventListener('resume', function () {
            if (!timer) timer = setInterval(refreshAll, 60000);
            refreshAll();
        });
    }
    if (!timer) timer = setInterval(refreshAll, 60000);
    refresh(item);
};
