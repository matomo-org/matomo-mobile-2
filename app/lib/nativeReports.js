// Matomo Mobile • GPL-3.0-or-later
var Alloy = require('alloy');
var PAGE = 40;
var CONCURRENCY = 3;

exports.create = function (session, publish) {
    var current = null, history = [], serial = 0, disposed = false;

    var graphs = require('reportGraph').create(session, emit);

    // Only projected scalar display fields leave JS. Never serialize a model,
    // API error, request, or report metadata into the dashboard.
    function display(value) {
        if (typeof value !== 'string' && typeof value !== 'number') return '';
        var text = String(value);
        var account = session.getAccount();
        var token = account && account.get && account.get('tokenAuth');
        if (token) text = text.split(token).join('[redacted]');
        return text.replace(/(https?:\/\/)[^/\s@]+@/gi, '$1')
            .replace(/([\w/])\?[^\s]*|((?:https?:\/\/|\/)[^\s?#]*)[?#][^\s]*/gi, '$1$2')
            .replace(/(?:token_auth|tokenAuth|password)\s*[:=]\s*[^\s&]+/gi, '[redacted]');
    }

    function section(model, parent, row) {
        var metric = parent ? parent.view.metric : model.getSortOrder();
        return {
            model: model,
            module: parent ? parent.childModule : model.getModule(),
            action: parent ? parent.childAction : model.getAction(),
            subtable: row && row.child,
            pending: true,
            view: {
                id: String(++serial), title: display(row ? row.title : model.getReportName()),
                date: '', metric: display(metric), metrics: [], rows: [], more: false, error: false
            }
        };
    }

    function emit() {
        if (!current || disposed) return;
        var sections = current.items.map(function (item) { return item.view; });
        publish({
            title: current.title,
            busy: current.items.some(function (item) { return item.pending; }),
            error: !sections.length || sections.some(function (s) { return s.error; }),
            canBack: history.length > 0,
            sections: sections
        });
    }

    // Detach before abort: Titanium can invoke the error handler synchronously.
    function cancel(item) {
        var request = item.request;
        item.request = null;
        if (request) request.abortRunningRequests();
    }

    function resetGraphs(page) {
        graphs.reset();
        page.items.forEach(function (item) {
            // Keep graph options for Back, but never retain an in-flight load.
            if (item.view.graph) item.view.graph.busy = false;
        });
    }

    function suspend() {
        var previous = current;
        current = null;
        if (previous) {
            resetGraphs(previous);
            previous.items.forEach(cancel);
        }
    }

    // Resolve known Matomo asset names locally. Never forward a logo URL to a view.
    function decorate(row, model) {
        var logo = model.getLogo && model.getLogo();
        if (typeof logo !== 'string' || logo.length > 150) return;
        var match = /^plugins\/Morpheus\/icons\/dist\/(flags|devices|browsers|os|brand)\/([a-z0-9_-]+)\.png$/i.exec(logo);
        if (!match) return;
        var family = match[1].toLowerCase(), code = match[2].toLowerCase();
        if (code === 'unknown' || code === 'xx' || code === 'zz') return;
        if (family === 'flags') {
            if (/^[a-z]{2}$/.test(code)) {
                row.flag = String.fromCodePoint(127462 + code.charCodeAt(0) - 97,
                    127462 + code.charCodeAt(1) - 97);
            }
        } else if (family === 'devices') {
            if (['desktop', 'tablet', 'smartphone', 'feature_phone', 'phablet'].indexOf(code) >= 0) {
                row.symbol = code === 'desktop' || code === 'tablet' ? code : 'phone';
            }
        } else if (family === 'browsers') {
            row.symbol = 'browser';
        } else {
            row.symbol = 'system';
        }
    }

    // A bar scale is meaningful only within one unit, including across pages.
    function updateBars(view) {
        var unit = null;
        var comparable = view.metrics.some(function (m) { return m.id === view.metric; });
        view.rows.forEach(function (row) {
            delete row.chartValue;
            var raw = row.value.trim();
            if (!/^[0-9]+(?:[.][0-9]+)?%?$/.test(raw)) return;
            var percent = raw.endsWith('%');
            if (unit !== null && unit !== percent) comparable = false;
            unit = percent;
            var number = Number(raw.replace(/%$/, ''));
            if (isFinite(number)) row.chartValue = number;
        });
        if (!comparable) view.rows.forEach(function (row) { delete row.chartValue; });
    }

    function readPage(item, collection) {
        var view = item.view;
        var columns = collection.getMetrics();
        var dimension = collection.hasDimension();
        var metrics = dimension ? Object.keys(columns).filter(function (key) {
            return key && key !== 'label' && key.indexOf('|') < 0 && display(key) === key;
        }).map(function (key) {
            return {id: key, title: display(columns[key]) || key};
        }) : [];
        var childModule = collection.getModule() || item.module;
        var childAction = collection.getActionToLoadSubTables();
        var firstPage = view.rows.length === 0;
        if (!firstPage && (!dimension || childModule !== item.childModule ||
            childAction !== item.childAction ||
            (view.metrics.some(function (m) { return m.id === view.metric; }) &&
             !metrics.some(function (m) { return m.id === view.metric; })))) {
            view.error = true;
            return;
        }
        var models = collection.models;
        var rows = (dimension ? models.slice(0, PAGE) : models).map(function (model) {
            var child = dimension && childAction && model.getSubtableId();
            var row = {
                title: display(model.getTitle()), value: display(model.getValue()),
                child: child && /^\d+$/.test(String(child)) ? String(child) : ''
            };
            if (dimension) decorate(row, model);
            if (!dimension) {
                var key = model.getSortOrder();
                if (typeof key === 'string' && /^[a-zA-Z0-9_.-]+$/.test(key) && display(key) === key) {
                    row.metricId = key;
                }
            }
            return row;
        });
        item.childModule = childModule;
        item.childAction = childAction;
        Object.assign(view, {
            date: display(collection.getReportDate()), metrics: metrics,
            rows: view.rows.concat(rows), more: dimension && models.length > PAGE
        });
        if (dimension) updateBars(view);
        if (!firstPage && view.rows.length > PAGE) view.expanded = true;
        if (firstPage) graphs.attach(view, collection);
    }

    function load(item) {
        var request = Alloy.createCollection('piwikProcessedReport');
        item.request = request;
        function finish(success) {
            if (item.request !== request) return;
            item.request = null;
            item.pending = false;
            if (success && request.columns != null) readPage(item, request);
            else item.view.error = true;
            pump();
        }

        var account = session.getAccount(), site = session.getWebsite();
        if (!account || !site) return finish(false);
        var date = session.getReportDate();
        var params = Object.assign({}, item.model.hasParameters() ? item.model.getParameters() : {}, {
            period: date ? date.getPeriodQueryString() : 'day',
            date: date ? date.getDateQueryString() : 'today',
            idSite: site.id, apiModule: item.module, apiAction: item.action,
            filter_limit: PAGE + 1, filter_offset: item.view.rows.length
        });
        if (item.subtable) params.idSubtable = item.subtable;
        try {
            request.fetchProcessedReports(item.view.metric, {
                account: account, segment: session.getSegment(), params: params,
                success: function () { finish(true); },
                error: function () { finish(false); }
            });
        } catch (error) {
            if (item.request !== request) throw error;
            finish(false);
        }
    }

    function pump() {
        var page = current;
        if (!page || page.loading) return;
        page.loading = true;
        var active = 0;
        for (var n = 0; current === page && n < page.items.length && active < CONCURRENCY; n++) {
            var item = page.items[n];
            if (item.pending && !item.request) load(item);
            if (item.request) active++;
        }
        page.loading = false;
        if (current === page) emit();
    }

    function open(title, models) {
        if (disposed) return;
        suspend();
        history = [];
        current = {title: display(title), items: models.map(function (model) { return section(model); })};
        pump();
    }

    function close() {
        if (!current) return;
        suspend();
        history = [];
        publish(null);
    }

    function reload(item, metric) {
        cancel(item);
        item.pending = true;
        if (metric !== undefined) {
            // A replacement first page must not inherit graph data or chart flags.
            item.view = {
                id: item.view.id, title: item.view.title, date: '', metric: metric,
                metrics: item.view.metrics, rows: [], more: false, error: false
            };
        } else {
            item.view.error = false;
        }
    }

    function refresh() {
        if (!current) return;
        // Subtable IDs are scoped to the old date and segment.
        var root = history[0] || current;
        var focus = current.focused ? current : history.find(function (page) { return page.focused; });
        suspend();
        history = [];
        current = focus || root;
        if (focus) history.push(root);
        root.items.forEach(function (item) { reload(item, item.view.metric); });
        pump();
    }

    function action(name, value) {
        if (!current) return false;
        if (name === 'detailClose') {
            close();
        } else if (name === 'detailBack') {
            if (!history.length) {
                close();
                return true;
            }
            suspend();
            current = history.pop();
            pump();
        } else if (name === 'detailRetry') {
            current.items.forEach(function (item) {
                if (item.view.error) reload(item);
            });
            pump();
        } else {
            var parts = String(value).split('|');
            var item = current.items.find(function (s) { return s.view.id === parts[0]; });
            if (!item || parts.length > 2) return false;
            var view = item.view, key = parts[1];
            if (name === 'detailGraph' || name === 'detailGraphMetric') {
                if (!view.graph || !key) return false;
                return graphs.action(view, name, key);
            }
            if (name === 'detailFocus' && parts.length === 1 && current.items.length > 1) {
                // Share the section with its category so Back keeps metric and page changes.
                history.push(current);
                suspend();
                current = {title: view.title, items: [item], focused: true};
            } else if (name === 'detailLess' && parts.length === 1 && view.expanded && !item.pending) {
                view.rows = view.rows.slice(0, PAGE);
                updateBars(view);
                view.more = true;
                view.expanded = false;
                view.error = false;
            } else if (name === 'detailMore' && parts.length === 1 && view.more && !item.pending) {
                reload(item);
            } else if (name === 'detailMetric' && key !== view.metric &&
                       key && (view.metrics.some(function (m) { return m.id === key; }) ||
                       view.rows.some(function (r) { return r.metricId === key; }))) {
                resetGraphs(current);
                reload(item, key);
            } else if (name === 'detailChild' && key) {
                var row = view.rows.find(function (r) { return r.child === key; });
                if (!row) return false;
                history.push(current);
                suspend();
                current = {title: row.title, items: [section(item.model, item, row)]};
            } else return false;
            pump();
        }
        return true;
    }

    session.on('websiteChanged', close);
    session.on('accountChanged', close);
    session.on('reportDateChanged', refresh);
    session.on('segmentChanged', refresh);
    function dispose() {
        if (disposed) return;
        disposed = true;
        session.off('websiteChanged', close);
        session.off('accountChanged', close);
        session.off('reportDateChanged', refresh);
        session.off('segmentChanged', refresh);
        close();
        graphs.dispose();
    }
    function focusedModel() {
        if (!current) return null;
        var focus = current.focused ? current : history.find(function (page) { return page.focused; });
        return focus ? focus.items[0].model : null;
    }
    return {focusedModel: focusedModel, open: open, action: action, close: close, dispose: dispose};
};
