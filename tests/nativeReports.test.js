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
    reply(data, child, metadata) {
        this.models = this.parse({
            prettyDate: 'Today', columns: {label: 'Page', visits: 'Visits', hits: 'Hits'},
            metadata: {module: 'Actions', actionToLoadSubTables: 'children'},
            reportData: data, reportMetadata: metadata || [{idsubdatatable: child}]
        }).map(row => new Row(row));
        this.options.success(this);
    }
}
globals.exports.definition.extendModel(Row);
globals.exports.definition.extendCollection(Collection);
const attachments = [];
let completeGraph, graphDisposed = 0;
const choices = [{id: 'visits', title: 'Visits'}, {id: 'hits', title: 'Hits'}];
const initialGraph = {
    staticAvailable: true, evolutionAvailable: true, mode: 'static',
    busy: false, error: false, png: '', metric: 'visits', choices: []
};
const reportGraph = {create(owner, notify) {
    assert.equal(owner, session);
    let generation = 0;
    return {
        attach(view, collection) {
            attachments.push(collection);
            view.chartsEnabled = collection.hasDimension();
            view.graph = {...initialGraph, metric: view.metric, choices: view.chartsEnabled ? [] : choices};
        },
        action(view, name, key) {
            const graph = view.graph;
            const ticket = ++generation;
            if (name === 'detailGraphMetric') {
                if (!graph.choices.some(c => c.id === key)) return false;
                graph.metric = key;
                graph.png = '';
            } else {
                if (!['static', 'evolution'].includes(key)) return false;
                Object.assign(graph, {mode: key, busy: true, png: '', error: false});
                completeGraph = (error = false) => {
                    if (ticket !== generation) return;
                    Object.assign(view.graph, {busy: false, error, png: error ? '' : 'aW1hZ2U='});
                    notify();
                };
            }
            notify();
            return true;
        },
        reset() { generation++; },
        dispose() { graphDisposed++; }
    };
}};
const provider = {};
vm.runInNewContext(fs.readFileSync(require.resolve('../app/lib/nativeReports'), 'utf8'), {
    exports: provider, require(name) {
        if (name === 'reportGraph') return reportGraph;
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
    chartsEnabled: true, graph: initialGraph,
    id: first().id, title: 'Pages', date: 'Today', metric: 'visits',
    metrics: [{id: 'visits', title: 'Visits'}, {id: 'hits', title: 'Hits'}],
    rows: [{title: 'https://example.org/path', value: '0', child: '9', chartValue: 0}], more: false, error: false
});
const id = first().id;
assert.equal(attachments[0], requests[0]);
assert.equal(reports.action('detailGraph', id + '|bad'), false);
assert.equal(reports.action('detailGraph', id + '|static'), true);
assert.equal(first().graph.busy, true);
const staleGraph = completeGraph;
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
staleGraph();
assert.deepEqual(first().graph, initialGraph);
assert.equal(updates, before);
assert.equal(first().id, id);
requests[5].reply({visits: 0, hits: 8});
assert.deepEqual(state.sections[1].metrics, []);
assert.equal(state.sections[1].rows[1].value, '8');
requests.slice(6).forEach(r => r.reply([]));
assert.equal(state.busy, false);
const summary = state.sections[1].id;
assert.ok(reports.action('detailGraphMetric', summary + '|hits'));
assert.equal(state.sections[1].graph.metric, 'hits');
assert.equal(state.sections[1].metric, 'visits');
reports.action('detailChild', id + '|9');
reports.action('detailBack');
assert.deepEqual(state.sections[1].graph.choices, choices);
assert.equal(state.sections[1].graph.metric, 'hits');
assert.equal(state.sections[1].rows[1].metricId, 'hits');
assert.equal(reports.action('detailMetric', summary + '|missing'), false);
assert.equal(reports.action('detailMetric', summary + '|visits'), false);
assert.equal(reports.action('detailFocus','missing'), false);
assert.equal(reports.action('detailFocus',summary+'|hits'), false);
const beforeFocus = requests.length;
assert.ok(reports.action('detailFocus',summary));
assert.equal(requests.length,beforeFocus);
assert.equal(state.sections.length,1);
assert.equal(first().id,summary);
assert.equal(reports.focusedModel(),model);
assert.equal(reports.action('detailFocus',summary),false);
assert.ok(reports.action('detailMetric', summary + '|hits'));
assert.equal(latest().options.params.filter_sort_column, 'hits');
latest().reply({visits: 0, hits: 8});
assert.equal(first().metric,'hits');
assert.ok(reports.action('detailBack'));
assert.equal(reports.focusedModel(),null);
assert.equal(state.sections[1].metric, 'hits');
reports.action('detailGraph', id + '|evolution');
completeGraph(true);
assert.equal(first().graph.error, true);
reports.action('detailGraph', id + '|evolution');
completeGraph();
assert.equal(first().graph.png, 'aW1hZ2U=');
assert.equal(first().graph.mode, 'evolution');
assert.equal(reports.action('detailMetric', id + '|unknown'), false);
reports.action('detailMetric', id + '|hits');
assert.equal(first().graph, undefined);
assert.equal(first().chartsEnabled, undefined);
assert.equal(reports.action('detailGraph', id + '|static'), false);
assert.equal(latest().options.params.filter_sort_column, 'hits');
latest().reply(Array.from({length: 41}, (_, n) => ({label: 'Page ' + n, hits: n, visits: 99})));
assert.equal(first().rows.length, 40);
assert.equal(first().rows[0].value, '0');
assert.equal(first().more, true);
const attached = attachments.length;
reports.action('detailGraph', id + '|static');
reports.action('detailMore', id);
assert.equal(latest().options.params.filter_offset, 40);
assert.equal(reports.action('detailMore', id), false);
latest().options.error(new Error('private'));
assert.ok(first().error && state.error);
reports.action('detailRetry');
assert.equal(latest().options.params.filter_offset, 40);
latest().getActionToLoadSubTables = () => 'different';
latest().reply([{label:'Incompatible',hits:1}]);
assert.ok(first().error);
assert.equal(first().rows.length,40);
reports.action('detailRetry');
latest().reply({visits: 1, hits: 12});
assert.ok(first().error);
assert.equal(first().rows.length,40);
assert.equal(first().metric,'hits');
assert.equal(first().rows[0].chartValue,0);
reports.action('detailRetry');
assert.equal(latest().options.params.filter_offset,40);
latest().reply([{label: 'Page 40', hits: '40%'}]);
assert.equal(first().rows[40].value,'40%');
assert.ok(first().rows.every(r => r.chartValue === undefined));
assert.equal(first().rows.length, 41);
assert.ok(first().expanded);
const beforeCollapse = requests.length;
assert.equal(reports.action('detailLess',id),true);
assert.equal(first().rows.length,40);
assert.ok(first().more && !first().expanded);
assert.equal(first().rows[0].chartValue,0);
assert.equal(reports.action('detailLess',id),false);
assert.equal(requests.length,beforeCollapse);
assert.equal(reports.action('detailMore',id),true);
assert.equal(latest().options.params.filter_offset,40);
assert.equal(reports.action('detailLess',id),false);
latest().reply([{label:'Page 40',hits:40}]);
assert.equal(first().rows.length,41);
assert.equal(attachments.length, attached);
completeGraph();
assert.equal(first().graph.png, 'aW1hZ2U=');
assert.ok(reports.action('detailFocus',id));
assert.equal(first().rows.length,41);
const beforeFilter = requests.length;
session.emit('segmentChanged');
assert.equal(requests.length,beforeFilter+1);
assert.equal(first().rows.length,0);
assert.equal(first().id,id);
assert.equal(state.sections.length,1);
assert.ok(state.canBack);
latest().reply([{label:'Filtered',hits:4}]);
assert.ok(reports.action('detailBack'));
assert.equal(state.sections.length,5);
assert.equal(first().rows[0].title,'Filtered');
assert.equal(state.sections[1].rows.length,0);
session.emit('segmentChanged');
assert.equal(first().graph, undefined);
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
const icons = ['flags/br','devices/smartphone','devices/tablet','devices/desktop','browsers/FF','os/IOS',
    'flags/xx','flags/invalid','devices/unknown','flags/br.png?private','../flags/br'];
latest().reply(icons.map(() => ({label:'Page',visits:1})), null,
    icons.map(icon => ({logo:'plugins/Morpheus/icons/dist/'+icon+'.png'})));
assert.deepEqual(first().rows.map(r => r.flag || r.symbol || ''), [
    '🇧🇷','phone','tablet','desktop','browser','system','','','','','']);
assert.ok(first().rows.every(r => r.title === 'Page' && r.value === '1'));
assert.doesNotMatch(JSON.stringify(state),/Morpheus/);
reports.action('detailGraph', first().id + '|static');
reports.action('detailClose');
assert.equal(state, null);
const closed = updates;
reports.dispose();
reports.dispose();
completeGraph();
assert.equal(updates, closed);
assert.equal(graphDisposed, 1);
assert.deepEqual(session.eventNames(), []);
reports.open('Ignored', [model]);
assert.equal(state, null);
console.log('nativeReports tests passed');
