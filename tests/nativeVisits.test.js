// GPL-3.0-or-later
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs');
const vm = require('node:vm');

const opened = [];
const requests = [], timers = new Set(), collections = {};
const alloy = {createCollection(name) { return new collections[name](); }};
const display = {
    row(visitor, id) {
        assert.equal(typeof id, 'string');
        assert.ok(visitor.city);
        return {id, title: visitor.city, subtitle: '', time: ''};
    },
    privateFields() { return [{title:'Demo',value:'Example'}]; },
    detail(visitor, register) {
        const referrer = {};
        register(referrer,'https://example.invalid/path?omit=1#part');
        return {title: visitor.city, fields: [referrer], actions: visitor.actions}; },
    counters(short, long) {
        return [short, long].map(c => ({title: 'Visits', value: String(c.visits)}));
    }
};
const modules = {
    alloy, visitDisplay: display, mobilePreferences: {getSeconds(fallback) {
        assert.equal(fallback, 45);
        return 10;
    }},
    L: key => key === 'General_Today' ? 'Today' : '',
    'date/formatter': {getPrettyDate: date => date.getDateQueryString()}
};
function load(path) {
    const context = {
        Ti:{Platform:{openURL:url=>opened.push(url)}},
        exports: {}, require(name) { assert.ok(modules[name], name); return modules[name]; },
        _: {extend: Object.assign, isArray: Array.isArray},
        setTimeout(fn, ms) {
            assert.equal(ms, 10000);
            assert.equal(timers.size, 0);
            timers.add(fn);
            return fn;
        },
        clearTimeout(fn) { timers.delete(fn); }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve(path), 'utf8'), context);
    return context.exports;
}

// Exercise the production model methods with a deterministic offline transport.
for (const name of ['piwikLastVisitDetails', 'piwikLiveVisitors']) {
    const definition = load('../app/models/' + name).definition;
    class Collection {
        fetch(options) {
            this.options = options;
            requests.push(this);
        }
        abortRunningRequests() {
            if (this.options) this.aborted = true;
        }
        reply(rows) {
            if (name === 'piwikLiveVisitors') {
                this.options.success(this, [[{visits: 2}], [{visits: 10}], rows]);
            } else {
                this.models = rows.map(attributes => ({attributes}));
                this.options.success(this, rows);
            }
        }
        fail() { this.options.error(this, new Error('private')); }
    }
    Collection.prototype.config = definition.config;
    collections[name] = definition.extendCollection(Collection);
}
const defaults = collections.piwikLiveVisitors.prototype.config.defaultParams;
const original = JSON.stringify(defaults);
const latest = () => requests.at(-1);
const params = () => latest().options.params || latest().config.defaultParams.urls[2];
const rows = (length, start = 0) => Array.from({length}, (_, i) => ({
    city: 'Place ' + (start + i), raw: 'private', actions: [{title: 'Page', value: 'Home'}]
}));
let account = {get: key => key === 'active' ? true : 'private'}, site = {id: 7};
let segment = null, date = null, state, changes = 0;
const session = Object.assign(new EventEmitter(), {
    getAccount: () => account, getWebsite: () => site,
    getSegment: () => segment, getReportDate: () => date
});
const api = load('../app/lib/nativeVisits').create(session, value => {
    const json = JSON.stringify(value);
    assert.doesNotMatch(json, /"private"|omit=1/);
    state = JSON.parse(json);
    changes++;
});
api.open('log');
assert.deepEqual(state, {
    mode: 'log', busy: true, error: false, period: 'Today', segment: '',
    canOlder: false, canNewer: false, counters: [], rows: [], selected: null
});
assert.equal(latest().options.account, account);
assert.equal(params().idSite, 7);
assert.equal(params().date, 'today');
assert.equal(api.action('visitRefresh'), false);
latest().reply(rows(16));
assert.equal(state.rows.length, 15);
assert.ok(state.canOlder && !state.canNewer);
assert.equal(timers.size, 0);
const oldId = state.rows[0].id;
assert.equal(api.action('visitSelect', oldId), true);
assert.deepEqual(state.selected.actions, rows(1)[0].actions);
const selection=state.selected.id, link=state.selected.fields[0].link;
assert.ok(state.selected.hasPrivate);
assert.equal(state.selected.privateFields,undefined);
assert.ok(api.action('visitPrivacy',selection));
assert.equal(state.selected.privateFields[0].value,'Example');
assert.ok(api.action('visitLink',link));
assert.deepEqual(opened,['https://example.invalid/path']);
api.pause();
api.resume();
assert.equal(state.selected.privateFields,null);
assert.ok(!api.action('visitLink','https://example.invalid'));
assert.ok(!api.action('visitPrivacy','old'));
api.action('visitBack');
assert.equal(state.selected, null);
assert.ok(!api.action('visitLink',link));
api.action('visitOlder');
assert.equal(params().filter_offset, 15);
latest().fail();
assert.ok(state.error && !state.busy);
api.action('visitRefresh');
assert.equal(params().filter_offset, 15);
latest().reply(rows(2, 15));
assert.ok(!state.canOlder && state.canNewer);
assert.equal(api.action('visitSelect', oldId), false);
api.action('visitNewer');
assert.equal(params().filter_offset, 0);
const stale = latest();
api.pause();
assert.ok(stale.aborted);
date = {getPeriodQueryString: () => 'week', getDateQueryString: () => 'yesterday'};
segment = {getName: () => 'Returning', getDefinition: () => 'private'};
session.emit('reportDateChanged');
session.emit('segmentChanged');
assert.equal(latest(), stale);
api.resume();
assert.equal(state.segment, 'Returning');
assert.equal(state.period, 'yesterday');
assert.equal(params().period, 'week');
assert.equal(latest().options.segment, segment);
stale.reply(rows(1));
assert.ok(state.busy && !state.rows.length);
latest().reply([]);
assert.ok(!state.busy && !state.error && !state.canOlder);
api.action('visitBack');
assert.equal(state, null);

api.open('live');
assert.equal(params().segment, 'private');
assert.equal(params().date, 'yesterday');
assert.equal(JSON.stringify(defaults), original);
latest().reply(rows(21));
assert.equal(state.rows.length, 20);
assert.deepEqual(state.counters.map(c => c.value), ['2', '10']);
const cancelled = [...timers][0];
api.action('visitSelect', state.rows[0].id);
assert.equal(timers.size, 0);
const count = requests.length;
cancelled();
api.pause();
api.resume();
assert.equal(requests.length, count);
assert.equal(state.selected.title, 'Place 0');
api.action('visitBack');
assert.equal(timers.size, 1);
api.action('visitOlder');
assert.equal(params().filter_offset, 20);
latest().fail();
assert.ok(state.error && !timers.size);
api.action('visitRefresh');
assert.equal(params().filter_offset, 20);
latest().reply(rows(3, 20));
assert.equal(timers.size, 0);
api.action('visitNewer');
latest().reply([]);
const tick = [...timers][0];
timers.delete(tick);
tick();
assert.ok(state.busy && timers.size === 0);
const interrupted = latest();
api.pause();
api.resume();
assert.ok(interrupted.aborted);
interrupted.reply(rows(2));
assert.ok(state.busy);
latest().fail();
assert.equal(state.error, true);
api.action('visitRefresh');
assert.equal(timers.size, 0);
segment = null;
session.emit('segmentChanged');
assert.equal(params().segment, undefined);
latest().reply([null]);
assert.ok(state.error && !state.rows.length);
api.action('visitRefresh');
latest().reply(rows(1));
assert.equal(timers.size, 1);
site = {id: 8};
session.emit('websiteChanged');
assert.equal(state, null);
assert.equal(timers.size, 0);
api.open('log');
api.action('visitClose');
assert.ok(latest().aborted);
api.open('live');
account = null;
session.emit('accountChanged');
assert.equal(state, null);
const closed = changes;
api.dispose();
api.dispose();
latest().reply(rows(1));
api.open('log');
assert.equal(changes, closed);
assert.deepEqual(session.eventNames(), []);
assert.equal(JSON.stringify(defaults), original);
console.log('nativeVisits tests passed');
