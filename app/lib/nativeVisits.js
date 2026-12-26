// Matomo Mobile • GPL-3.0-or-later
var Alloy = require('alloy');
var display = require('visitDisplay');
var preferences = require('mobilePreferences');

exports.create = function (session, publish) {
    var state = null, account, site, visitors = [], serial = 0;
    var request = null, timer = null, generation = 0;
    var paused = false, disposed = false, offset = 0, target = 0;

    var links = Object.create(null), selectedVisitor = null;
    function forget() {
        links = Object.create(null);
        selectedVisitor = null;
    }

    function register(field, url) {
        if (!field || typeof url !== 'string' || /[\\\s\x00-\x1f]/.test(url)) return;
        // Only the host and a short-lived handle cross the dashboard bridge.
        var target = url.split(/[?#]/)[0];
        var match = /^https?:\/\/([a-z0-9.-]+)(?::[0-9]{1,5})?(?:\/|$)/i.exec(target);
        var token = account.get && account.get('tokenAuth');
        if (token && target.indexOf(token) >= 0) return;
        if (!match || /(?:token_auth|password|access_token)/i.test(target)) return;
        field.host = match[1];
        field.link = String(++serial);
        links[field.link] = target;
    }

    function valid() {
        return state && account && site && account === session.getAccount() &&
            site === session.getWebsite() && (!account.get || account.get('active') !== false);
    }

    function stop() {
        generation++;
        if (timer !== null) clearTimeout(timer);
        timer = null;
        var old = request;
        request = null;
        if (old) old.abortRunningRequests();
    }

    function close() {
        if (!state) return;
        forget();
        state = null;
        stop();
        visitors = [];
        account = site = null;
        publish(null);
    }

    function emit() {
        if (!valid()) return close();
        if (!paused) publish(Object.assign({}, state));
    }

    function schedule() {
        if (!state || paused || state.mode !== 'live' || state.selected || offset || target ||
            request || timer !== null) return;
        var ticket = generation;
        timer = setTimeout(function () {
            if (ticket !== generation) return;
            timer = null;
            load(0);
        }, preferences.getSeconds(45) * 1000);
    }

    function pageSize() {
        return state.mode === 'live' ? 20 : 15;
    }

    function load(start) {
        if (!valid()) return close();
        stop();
        forget();
        target = start;
        state.selected = null;
        state.error = false;
        state.busy = true;
        var date = session.getReportDate(), segment = session.getSegment();
        var period = date ? date.getPeriodQueryString() : 'day';
        var day = date ? date.getDateQueryString() : 'today';
        state.period = date ? (require('date/formatter').getPrettyDate(date) || String(day)) :
            require('L')('General_Today');
        state.segment = segment ? String(segment.getName() || '') : '';
        if (paused) return;

        var ticket = generation, size = pageSize();
        // Fixed offsets allow a round trip to the exact first page. The extra
        // visitor only determines whether the Older button is available.
        var params = {idSite: site.id, period: period, date: day,
            filter_offset: start, filter_limit: size + 1};
        emit();
        if (ticket !== generation) return;

        function finish(data, short, long) {
            if (ticket !== generation) return;
            generation++;
            request = null;
            if (!valid()) return close();
            state.busy = false;
            state.error = !Array.isArray(data) || data.some(function (visitor) {
                return !visitor || typeof visitor !== 'object' || Array.isArray(visitor);
            });
            if (!state.error) {
                var page = data.slice(0, size);
                var rows = page.map(function (visitor) {
                    return display.row(visitor, String(++serial));
                });
                var counters = state.mode === 'live' ? display.counters(short, long) : [];
                visitors = page;
                offset = start;
                state.rows = rows;
                state.counters = counters;
                state.canOlder = data.length > size;
                state.canNewer = offset > 0;
            }
            emit();
            schedule();
        }

        function fail() { finish(null); }
        try {
            if (state.mode === 'live') {
                var live = Alloy.createCollection('piwikLiveVisitors');
                request = live;
                // fetchVisitors mutates bulk parameters. Isolate them from the
                // shared Alloy defaults and keep both rolling counters intact.
                var defaults = live.config.defaultParams;
                var urls = defaults.urls.map(function (url) {
                    return Object.assign({}, url, url.method === 'Live.getLastVisitsDetails' ? params : {});
                });
                live.config = Object.assign({}, live.config, {
                    defaultParams: Object.assign({}, defaults, {urls: urls})
                });
                live.fetchVisitors(account, segment, site.id, function (_, short, long, data) {
                    finish(data, short, long);
                }, fail);
            } else {
                var log = Alloy.createCollection('piwikLastVisitDetails');
                request = log;
                log.fetch({
                    account: account, segment: segment, params: params, reset: true,
                    success: function () {
                        if (ticket !== generation) return;
                        finish(log.models.map(function (model) { return model.attributes; }));
                    },
                    error: fail
                });
            }
        } catch (error) {
            if (ticket !== generation) throw error;
            fail();
        }
    }

    function restart() {
        if (!state) return;
        visitors = [];
        offset = 0;
        state.rows = [];
        state.counters = [];
        state.canNewer = state.canOlder = false;
        load(0);
    }

    function open(mode) {
        if (disposed || (mode !== 'log' && mode !== 'live')) return;
        account = session.getAccount();
        site = session.getWebsite();
        state = {mode: mode};
        restart();
    }

    function action(name, value) {
        if (!state) return false;
        if (!valid() || name === 'visitClose') {
            close();
            return true;
        }
        if (name === 'visitBack') {
            if (!state.selected) close();
            else {
                forget();
                state.selected = null;
                emit();
                schedule();
            }
            return true;
        }
        if (paused || state.busy) return false;
        if (name === 'visitPrivacy') {
            if (!state.selected || !state.selected.hasPrivate || value !== state.selected.id) return false;
            state.selected.privateFields = state.selected.privateFields ? null : display.privateFields(selectedVisitor);
            emit();
            return true;
        }
        if (name === 'visitLink') {
            if (!state.selected || typeof value !== 'string' || !links[value]) return false;
            Ti.Platform.openURL(links[value]);
            return true;
        }
        if (name === 'visitRefresh') load(state.error ? target : offset);
        else if (state.selected) return false;
        else if (name === 'visitOlder' && state.canOlder) load(offset + pageSize());
        else if (name === 'visitNewer' && state.canNewer) load(offset - pageSize());
        else if (name === 'visitSelect') {
            var index = state.rows.findIndex(function (row) { return row.id === value; });
            if (index < 0) return false;
            stop();
            selectedVisitor = visitors[index];
            state.selected = display.detail(selectedVisitor, register);
            state.selected.id = String(++serial);
            state.selected.hasPrivate = display.privateFields(selectedVisitor).length > 0;
            emit();
        } else return false;
        return true;
    }

    function pause() {
        if (state && state.selected && state.selected.privateFields) {
            state.selected.privateFields = null;
            emit();
        }
        paused = true;
        stop();
    }

    function resume() {
        if (!paused || disposed) return;
        paused = false;
        if (!valid()) return close();
        if (state.busy || (state.mode === 'live' && !offset && !target && !state.selected)) load(target);
        else emit();
    }

    session.on('accountChanged', close);
    session.on('websiteChanged', close);
    session.on('segmentChanged', restart);
    session.on('reportDateChanged', restart);
    function dispose() {
        if (disposed) return;
        disposed = true;
        session.off('accountChanged', close);
        session.off('websiteChanged', close);
        session.off('segmentChanged', restart);
        session.off('reportDateChanged', restart);
        close();
    }
    return {open: open, action: action, pause: pause, resume: resume, dispose: dispose};
};
