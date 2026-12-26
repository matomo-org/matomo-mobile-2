// GPL-3.0-or-later
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs');
const vm = require('node:vm');

// Use the real Alloy parser and sort/parameter logic with an offline transport.
const requests = [];
const globals = {exports: {}, _: {
    extend: Object.assign, clone: obj => ({...obj}), isArray: Array.isArray,
    isObject: obj => typeof obj === 'object', isUndefined: x => x === undefined, isNull: x => x === null
}};
vm.runInNewContext(fs.readFileSync(require.resolve('../app/models/piwikProcessedReport'), 'utf8'), globals);
class Row {
    constructor(data) { this.data = data; }
    get(key) { return this.data[key]; }
}
class Collection {
    fetch(options) { this.options = options; requests.push(this); }
    abortRunningRequests() {
        if (this.options) {
            this.aborted = true;
            this.options.error();
        }
    }
    reply(data, child) {
        this.models = this.parse({
            prettyDate: 'Today', columns: {label: 'Page', visits: 'Visits', hits: 'Hits'},
            metadata: {module: 'Actions', actionToLoadSubTables: 'children'},
            reportData: data, reportMetadata: [{idsubdatatable: child}]
        }).map(row => new Row(row));
        this.options.success(this);
    }
}
globals.exports.definition.extendModel(Row);
globals.exports.definition.extendCollection(Collection);
const provider = {};
vm.runInNewContext(fs.readFileSync(require.resolve('../app/lib/nativeReports'), 'utf8'), {
    exports: provider, require(name) {
        assert.equal(name, 'alloy');
        return {createCollection(type) {
            assert.equal(type, 'piwikProcessedReport');
            return new Collection();
        }};
    }
});
const account = {get: () => 'fixture-secret'};
let date = null, segment = null;
const session = Object.assign(new EventEmitter(), {
    getAccount: () => account, getWebsite: () => ({id: 5}),
    getSegment: () => segment, getReportDate: () => date
});
const model = {
    getReportName: () => 'Pages', getSortOrder: () => 'visits',
    getModule: () => 'Actions', getAction: () => 'pages',
    hasParameters: () => true, getParameters: () => ({custom: 7})
};
let state, updates = 0;
const reports = provider.create(session, detail => {
    const json = JSON.stringify(detail);
    assert.doesNotMatch(json, /fixture-secret|token_auth|private/);
    state = JSON.parse(json);
    updates++;
});
const latest = () => requests.at(-1);
const first = () => state.sections[0];
reports.open('Overview #1', Array(5).fill(model));
assert.equal(state.title, 'Overview #1');
assert.equal(requests.length, 3);
assert.equal(state.busy, true);
requests[0].reply([{label: 'https://private@example.org/path?token_auth=fixture-secret', visits: 0}], 9);
assert.equal(requests.length, 4);
assert.deepEqual(first(), {
    id: first().id, title: 'Pages', date: 'Today', metric: 'visits',
    metrics: [{id: 'visits', title: 'Visits'}, {id: 'hits', title: 'Hits'}],
    rows: [{title: 'https://example.org/path', value: '0', child: '9', chartValue: 0}], more: false, error: false
});
const id = first().id;
assert.equal(reports.action('detailChild', id + '|99'), false);
reports.action('detailChild', id + '|9');
assert.ok(requests.slice(1, 4).every(r => r.aborted));
assert.equal(state.canBack, true);
assert.deepEqual({...latest().options.params}, {
    period: 'day', date: 'today', idSite: 5, apiModule: 'Actions', apiAction: 'children',
    idSubtable: '9', filter_limit: 41, filter_offset: 0, custom: 7,
    sortOrderColumn: 'visits', filter_sort_column: 'visits'
});
const stale = latest();
reports.action('detailBack');
const before = updates;
stale.reply([]);
assert.equal(updates, before);
assert.equal(first().id, id);
requests[5].reply({visits: 0, hits: 8});
assert.deepEqual(state.sections[1].metrics, []);
assert.equal(state.sections[1].rows[1].value, '8');
requests.slice(6).forEach(r => r.reply([]));
assert.equal(state.busy, false);
assert.equal(reports.action('detailMetric', id + '|unknown'), false);
reports.action('detailMetric', id + '|hits');
assert.equal(latest().options.params.filter_sort_column, 'hits');
latest().reply(Array.from({length: 41}, (_, n) => ({label: 'Page ' + n, hits: n, visits: 99})));
assert.equal(first().rows.length, 40);
assert.equal(first().rows[0].value, '0');
assert.equal(first().more, true);
reports.action('detailMore', id);
assert.equal(latest().options.params.filter_offset, 40);
assert.equal(reports.action('detailMore', id), false);
latest().options.error(new Error('private'));
assert.ok(first().error && state.error);
reports.action('detailRetry');
assert.equal(latest().options.params.filter_offset, 40);
latest().reply([{label: 'Page 40', hits: 40}]);
assert.equal(first().rows.length, 41);
assert.ok(!state.error && !first().more);
reports.open('New', [model]);
const old = latest();
date = {getPeriodQueryString: () => 'week', getDateQueryString: () => 'yesterday'};
session.emit('reportDateChanged');
assert.ok(old.aborted);
assert.equal(latest().options.params.period, 'week');
segment = {name: 'private'};
session.emit('segmentChanged');
assert.equal(latest().options.segment, segment);
old.reply([{label: 'stale'}]);
assert.ok(state.busy && !first().rows.length);
session.emit('websiteChanged');
assert.equal(state, null);
reports.open('New', [model]);
session.emit('accountChanged');
assert.equal(state, null);
reports.open('New', [model]);
reports.action('detailClose');
assert.equal(state, null);
reports.dispose();
assert.deepEqual(session.eventNames(), []);
reports.open('Ignored', [model]);
assert.equal(state, null);
console.log('nativeReports tests passed');
