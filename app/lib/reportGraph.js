// GPL-3.0-or-later. Graph metadata stays in Alloy. Send only bounded image data to native views.
function parameters(url) {
    if (typeof url !== 'string' || url.indexOf('?') < 0) return null;
    var values = Object.create(null);
    try {
        url.slice(url.indexOf('?') + 1).replace(/&amp;/g, '&').split('&').forEach(function (part) {
            var i = part.indexOf('=');
            if (i < 1) return;
            var name = decodeURIComponent(part.slice(0, i));
            if (/^(module|method|apiModule|apiAction|period|date|graphType|idGoal|idDimension|idSubtable|idCustomReport|idSite|label|labels|segment)$/.test(name)) {
                values[name] = decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' '));
            }
        });
    } catch (_) { return null; }
    return values.module === 'API' && values.method === 'ImageGraph.get' &&
        values.apiModule && values.apiAction && values.date && values.period ? values : null;
}

exports.create = function (session, notify) {
    var settings = require('alloy').createCollection('AppSettings').settings();
    var sources = new WeakMap(), pending, displayed, disposed = false;

    function reset() {
        var previous = pending;
        pending = null;
        if (previous) {
            previous.graph.busy = false;
            try { previous.client.abort(); } catch (_) {}
        }
        // Bound bridge traffic even when the catalog contains dozens of cards.
        if (displayed) displayed.png = '';
        displayed = null;
    }

    function attach(view, collection) {
        view.chartsEnabled = !!settings.areGraphsEnabled();
        if (!view.chartsEnabled || disposed) return;
        var urls = {static: parameters(collection.getImageGraphUrl()),
            evolution: parameters(collection.getEvolutionImageGraphUrl())};
        if (!urls.static && !urls.evolution) return;
        var choices = [];
        if (!collection.hasDimension()) {
            collection.models.forEach(function (row, i) {
                var key = row.getSortOrder();
                if (typeof key === 'string' && /^[a-zA-Z0-9_.-]+$/.test(key)) {
                    choices.push({id:key, title:view.rows[i].title});
                }
            });
        }
        var metric = view.metric;
        if (choices.length && !choices.some(function (m) {return m.id === metric;})) metric = choices[0].id;
        view.graph = {staticAvailable:!!urls.static, evolutionAvailable:!!urls.evolution,
            mode:urls.evolution && (!urls.static || settings.preferEvolutionGraphs()) ? 'evolution' : 'static',
            busy:false, error:false, png:'', metric:metric, choices:choices};
        sources.set(view.graph, urls);
    }

    function action(view, name, key) {
        var g = view.graph, urls = sources.get(g);
        if (disposed || !urls || !settings.areGraphsEnabled()) return false;
        if (name === 'detailGraphMetric') {
            if (!g.choices.some(function (c) {return c.id === key;})) return false;
            g.metric = key;
        } else if (name === 'detailGraph' && (key === 'static' || key === 'evolution') && urls[key]) {
            if (urls.static && urls.evolution && g.mode !== key) {
                settings.setPreferEvolutionGraphs(key === 'evolution');
                settings.save();
            }
            g.mode = key;
        } else return false;
        reset();
        var account = session.getAccount(), site = session.getWebsite();
        var id = site && site.getSiteId(), endpoint = account && account.get('accessUrl');
        var token = account && account.get('tokenAuth'), params = Object.assign({}, urls[g.mode]);
        if (!id || !token || !/^https:\/\//i.test(endpoint) || account.get('active') === false ||
            (params.idSite && String(id) !== params.idSite)) {
            g.error = true;
            notify();
            return true;
        }
        function finish(png) {
            if (!pending || pending.client !== client) return;
            pending = null;
            g.busy = false;
            if (session.getAccount() !== account || session.getWebsite() !== site ||
                site.getSiteId() !== id || account.get('active') === false ||
                account.get('tokenAuth') !== token || account.get('accessUrl') !== endpoint ||
                !settings.areGraphsEnabled()) png = '';
            g.error = !png;
            g.png = png;
            if (png) displayed = g;
            notify();
        }
        g.busy = true;
        g.error = false;
        var client;
        try {
            client = Ti.Network.createHTTPClient({timeout:20000,autoRedirect:false,validatesSecureCertificate:true});
            pending = {client:client, graph:g};
            var segment = session.getSegment();
            if (segment) params.segment = segment.getDefinition();
            Object.assign(params, {idSite:id,token_auth:token,width:1040,height:540,showLegend:1,
                showMetricTitle:1,legendAppendMetric:1,language:require('Piwik/Locale').getLocale(),
                colors:'F47A36,007D82,10182F,52637A,FFBC85',backgroundColor:'FFFFFF'});
            if (g.metric) params.columns = params.filter_sort_column = g.metric;
            var body = Object.keys(params).map(function (k) {
                return encodeURIComponent(k)+'='+encodeURIComponent(params[k]);
            }).join('&');
            client.onerror = function () { finish(''); };
            client.onload = function () {
                if (!pending || pending.client !== client) return;
                try {
                    var blob = client.responseData;
                    if (client.status !== 200 || !blob || !blob.length || blob.length > 180000 ||
                        !/^image\/png\b/i.test(client.getResponseHeader('Content-Type'))) return finish('');
                    var data = Ti.Utils.base64encode(blob).toString().replace(/\s/g,'');
                    finish(/^iVBORw0KGgo/.test(data) ? data : '');
                } catch (_) { finish(''); }
            };
            client.open('POST', endpoint);
            client.setRequestHeader('Content-Type','application/x-www-form-urlencoded');
            notify();
            client.send(body);
        } catch (_) {
            if (client) finish('');
            else { g.error = true; g.busy = false; notify(); }
        }
        return true;
    }
    return {attach:attach, action:action, reset:reset, dispose:function () { disposed = true; reset(); }};
};
