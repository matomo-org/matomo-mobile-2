// Exercise only state transitions with no credentials, network or sample traffic.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const events = {}, handlers = {}, requests = [], sent = [];
let site, owner, list, timer, legacy, opens = 0;
const props = new Map();
const read = (key, fallback) => props.get(key) ?? fallback;
const write = (key, value) => props.set(key, value);
global.Ti = {App: {Properties: {getInt:read, getString:read, setInt:write, setString:write}}};
const preferences = require('../../app/lib/mobilePreferences');
function tick() {
    assert.ok(timer);
    const callback = timer.fn;
    timer = null;
    callback();
}
const win = {add() {}, addEventListener(name, fn) { handlers[name] = fn; }};
const detailListeners = {}, pages = [], filters = [];
const graphActions = [];
const native = {exports: {}, require(name) {
    if (name === 'reportGraph') return {create(current, emit) {
        return {
            reset() {}, dispose() {},
            attach(view) {
                view.chartsEnabled = false;
                view.graph = {staticAvailable:true, evolutionAvailable:true, busy:false, error:false,
                    mode:'static', metric:'visits', choices:[{id:'visits',title:'Visits'},{id:'hits',title:'Hits'}]};
            },
            action(view, name, key) {
                graphActions.push([name, view.id+'|'+key]);
                if (name === 'detailGraph') view.graph.mode = key;
                else view.graph.metric = key;
                emit();
                return true;
            }
        };
    }};
    assert.equal(name, 'alloy');
    return {createCollection(name) {
        assert.equal(name, 'piwikProcessedReport');
        return {
            columns: {}, getMetrics: () => ({visits:'Visits', hits:'Hits'}),
            getModule: () => 'Plugin', getActionToLoadSubTables: () => 'children',
            hasDimension: () => true, getReportDate: () => 'Today',
            models: Array(41).fill({getTitle: () => 'Demo', getValue: () => '21', getSubtableId: () => 7}),
            abortRunningRequests() { this.aborted = true; },
            fetchProcessedReports(metric, options) { pages.push({metric, options, request:this}); }
        };
    }};
}};
vm.runInNewContext(fs.readFileSync('app/lib/nativeReports.js','utf8'), native);
const session = {
    getReportDate: () => null, getSegment: () => null,
    getWebsite: () => site, getAccount: () => owner, resetSegment() {},
    setWebsite(value, account) { site=value; owner=account; if (handlers.websiteChanged) handlers.websiteChanged(); },
    on(name, fn) {
        if ((name === 'websiteChanged' || name === 'accountChanged') && !handlers[name]) handlers[name] = fn;
        else detailListeners[name] = fn;
    },
    off(name, fn) {
        if (detailListeners[name] === fn) delete detailListeners[name];
        if (handlers[name] === fn) delete handlers[name];
    }
};
const reports = {
    fetchLive(a,s,cb) {return this.fetch(a,s,'live-only',cb);},
    fetch(a,s,period,cb) {
    const job={a,s,period,cb,abort() {this.aborted=true;}};
    requests.push(job);
    return job;
}};
const visitInstances = [];
const nativeVisits = {create(current, publish) {
    assert.equal(current,session);
    const instance = {
        publish, calls:[], pauses:0, resumes:0, disposed:false,
        open(mode) {
            this.data = {mode,busy:false,error:false,period:'Today',segment:'All visits',
                canOlder:true,canNewer:false,counters:[{title:'Visits',value:'1'}],
                rows:[{id:'row1',title:'Demo',subtitle:'Direct',time:'12:00'}],selected:null};
            publish(this.data);
        },
        action(name,value) {
            this.calls.push([name,value]);
            if (name === 'visitClose') return publish(null);
            if (name === 'visitSelect') this.data.selected = {
                id:'selection1',title:'Demo',hasPrivate:true,
                fields:[{title:'Source',value:'Demo',host:'example.test',link:'field1'}],
                actions:[{title:'Page',value:'Home',host:'example.test',link:'action1'}]
            };
            if (name === 'visitPrivacy') {
                const selected = this.data.selected;
                selected.privateFields = selected.privateFields ? null : [{title:'Demo field',value:'private-fixture'}];
            }
            if (name === 'visitBack') this.data.selected = null;
            publish(this.data);
        },
        pause() {
            this.pauses++;
            if (this.data.selected) this.data.selected.privateFields = null;
        },
        resume() { this.resumes++; publish(this.data); },
        dispose() { this.disposed = true; publish(null); }
    };
    visitInstances.push(instance);
    return instance;
}};
const context = {exports:{}, require(name) {
    if (name==='nativeVisits') return nativeVisits;
    if (name==="L") return key => key;
    if (name==='mobilePreferences') return preferences;
    if (name==='nativeReports') return native.exports;
    if (name==='reportFilters') return {open(current, action) {
        assert.equal(current, session);
        filters.push(action);
        if (action === 'detailSegment') return false;
        handlers.blur();
        return true;
    }};
    if (name==='session') return session;
    if (name==='mobileReports') return reports;
    if (name==='layout') return {open() {},startRecordingWindows() {}};
    throw Error(name);
}, Ti:{UI:{createWindow:()=>win, createButton:()=>({addEventListener(){}})},App:{
    addEventListener(name,fn) { events[name]=fn; }, removeEventListener(name){delete events[name];},
    Properties:{setString(){}}, fireEvent(name,e) {
        assert.equal(name,'matomoDashboard');
        if(e.json!=='close') sent.push(JSON.parse(e.json));
    }
}},setTimeout(fn,ms) {
    assert.ok(!timer, 'at most one scheduled poll');
    timer = {fn, ms};
    return timer;
},clearTimeout(id){if(id === timer) timer = null;}};
const model = n => ({getName:()=>String(n),getSiteId:()=>n});
const act = (action,value)=>events.matomoAction({action,value});
site=model(1);
owner={id:'account'};
vm.runInNewContext(fs.readFileSync('app/lib/iosDashboard.js','utf8'), context);
let metadata, args;
const entry = (name, dimension, module = 'Plugin') => ({
    get: key => key === 'category' ? 'Custom' : null,
    getReportName: () => name, getModule: () => module, getAction: () => dimension ? 'rows' : 'get',
    hasParameters: () => false, getSortOrder: () => "visits",
    hasDimension: () => dimension, privateField: 'never-bridge-this'
});
const alloy = {
    createCollection(name) {
        if (name === 'piwikReports') {
            const callbacks = {};
            metadata = {
                on(event, fn) { callbacks[event] = fn; },
                off(event) { delete callbacks[event]; },
                abortRunningRequests() { this.aborted = true; },
                fetchAllReports(account, website) {
                    assert.equal(account, owner);
                    assert.equal(website, site);
                    this.finish = callbacks.reset;
                    this.fail = callbacks.error;
                }
            };
            return metadata;
        }
        return {fetchWebsites(_,params){list=params;}};},
    createController(name, options){args=options;return {open(){legacy=name; opens++;}};}
};
context.exports.open(alloy);
handlers.open();
handlers.focus();
act('ready');
assert.equal(requests.length,1);
assert.equal(sent.at(-1).start,'home');
assert.equal(sent.at(-1).seconds,60);
assert.ok(!timer);
assert.equal(requests[0].period,'last7');
act('period','yesterday');
assert(requests[0].aborted);
requests[0].cb(null,{stale:true});
assert(!sent.at(-1).report);
const initialRevision = sent.at(-1).siteRevision;
act('sites');
const pendingList = list;
act('sites');
assert.equal(list,pendingList);
list.error();
assert.ok(sent.at(-1).siteError);
act('sites');
assert.equal(sent.at(-1).siteError,false);
list.success({models:[site,model(2)]});
act('select','2');
assert.notEqual(sent.at(-1).siteRevision,initialRevision);
pendingList.success({models:[model(1)]});
assert.deepEqual(sent.at(-1).sites,[]);
assert(requests[1].aborted);
assert.equal(requests[2].s.getSiteId(),2);
assert.equal(requests[2].period,'yesterday');
requests[1].cb(null,{stale:true});
requests[2].cb(null,{visitors:null,series:[]});
assert.equal(sent.at(-1).selected,'2');
assert.equal(sent.at(-1).report.visitors,null);
const historyStamp = sent.at(-1).updated;
act('live','1');
act('live','1');
assert.equal(timer.ms,60000);
assert.equal(requests.length,3, 'reuse a fresh report');
act('seconds','5');
act('seconds','0');
act('start','reports');
act('start','settings');
assert.equal(timer.ms,5000);
assert.equal(sent.at(-1).start,'reports');
tick();
assert.equal(requests.at(-1).period,'live-only');
act('refresh');
assert.equal(requests.length,4);
assert.ok(!timer);
requests.at(-1).cb(true);
assert.equal(sent.at(-1).liveFailed,true);
assert.equal(sent.at(-1).failed,false);
tick();
requests.at(-1).cb(null,{visitors:0,rows:[]});
assert.equal(sent.at(-1).pulse.visitors,0);
assert.equal(sent.at(-1).updated,historyStamp);
assert.equal(sent.at(-1).report.visitors,null);
tick();
events.pause();
assert(requests.at(-1).aborted);
requests.at(-1).cb(null,{visitors:88});
assert.ok(!timer);
events.resume();
events.resume();
assert.equal(timer.ms,5000);
handlers.blur();
assert.ok(!timer);
handlers.focus();
tick();
act('live','0');
assert(requests.at(-1).aborted);
assert.ok(!timer);
assert.equal(metadata, undefined);
act('catalog','1');
const first = metadata;
act('catalog','1');
assert.equal(metadata,first);
assert.ok(sent.at(-1).catalogBusy);
first.fail(first);
assert.ok(sent.at(-1).catalogError);
act('retryCatalog');
metadata.models = [];
metadata.finish(metadata);
assert.deepEqual(sent.at(-1).catalog, []);
act('retryCatalog');
const rows = entry('Same title',true), totals = entry('Same title',false);
metadata.models = [rows, totals, {...entry('Demo?token_auth=never-bridge-this',false,'Extra'),get:()=>''}, entry('Hidden', true, 'API'), entry('Hidden', true, 'MultiSites')];
metadata.finish(metadata);
const group = sent.at(-1).catalog[0];
assert.equal(group.title,'Custom');
const uncategorized = sent.at(-1).catalog[1];
assert.ok(uncategorized.canOpen);
assert.equal(uncategorized.items[0].title,'Demo');
assert.equal(group.items.length,2);
assert.ok(!JSON.stringify(sent).includes('never-bridge-this'));
assert.equal(sent.at(-1).detail,null);
const beforeDetail = opens;
act('report',group.id);
assert.equal(opens,beforeDetail);
const detail = () => sent.at(-1).detail;
assert.equal(detail().sections.length,2);
assert.equal(detail().title,'Custom');
pages[0].options.success();
pages[1].options.error();
assert.ok(detail().error);
act('detailRetry');
function finishFlatPage(page) {
    page.request.hasDimension = () => false;
    page.request.models = ['visits','hits',''].map(key => ({
        getTitle: () => key || 'Other', getValue: () => '21', getSortOrder: () => key
    }));
    page.options.success();
}
finishFlatPage(pages.at(-1));
const flat = detail().sections[1];
assert.deepEqual(flat.metrics, []);
assert.equal(flat.rows[1].metricId,'hits');
assert.equal(flat.rows[2].metricId,undefined);
assert.equal(detail().sections[0].rows[0].metricId,undefined);
const pageCount = pages.length;
act('detailMetric',flat.id+'|');
assert.equal(pages.length,pageCount);
act('detailMetric',flat.id+'|'+flat.rows[1].metricId);
assert.equal(pages.length,pageCount+1);
assert.equal(pages.at(-1).metric,'hits');
finishFlatPage(pages.at(-1));
assert.equal(detail().sections[1].metric,flat.rows[1].metricId);
assert.equal(detail().sections[0].metric,'visits');
assert.ok(!detail().error);
const section = detail().sections[0];
assert.ok(section.more);
act('detailFocus', section.id);
assert.equal(detail().sections.length,1);
assert.equal(detail().sections[0].id,section.id);
act('detailBack');
assert.equal(detail().sections[1].id,flat.id);
assert.deepEqual(graphActions, []);
act('detailGraph', section.id+'|static');
act('detailGraph', section.id+'|evolution');
act('detailGraphMetric', section.id+'|hits');
assert.deepEqual(graphActions, [
    ['detailGraph', section.id+'|static'],
    ['detailGraph', section.id+'|evolution'],
    ['detailGraphMetric', section.id+'|hits']
]);
assert.equal(detail().sections[0].graph.mode, 'evolution');
assert.equal(detail().sections[0].graph.metric, 'hits');
assert.equal(detail().sections[0].chartsEnabled, false);
act('detailMore',section.id);
assert.equal(pages.at(-1).options.params.filter_offset,40);
pages.at(-1).options.success();
assert.ok(detail().sections[0].expanded);
act('detailLess',section.id);
assert.equal(detail().sections[0].rows.length,40);
act('detailMetric',section.id+'|hits');
assert.equal(pages.at(-1).metric,'hits');
pages.at(-1).options.success();
act('detailChild',section.id+'|7');
assert.equal(pages.at(-1).options.params.idSubtable,'7');
assert.ok(detail().canBack);
act('detailBack');
assert.equal(detail().title,'Custom');
act('detailSegment');
assert.equal(sent.at(-1).filterFailed,true);
act('detailDate');
assert.deepEqual(filters,['detailSegment','detailDate']);
const hidden = sent.length;
detailListeners.reportDateChanged();
assert.equal(sent.length,hidden);
handlers.focus();
assert.ok(detail().busy);
assert.equal(sent.at(-1).filterFailed,false);
act('detailAdvanced');
assert.equal(legacy,'report_composite');
assert.equal(args.reportCategory,'Custom');
act('detailClose');
assert.equal(detail(),null);
act('report',group.items[0].id);
assert.equal(detail().sections.length,1);
act('detailAdvanced');
assert.equal(legacy,'report_with_dimension');
assert.equal(args.report,rows);
act('detailClose');
act('report',group.items[1].id);
act('detailAdvanced');
assert.equal(legacy,'report_without_dimension');
assert.equal(args.report,totals);
act('detailClose');
const openedBeforeLive = opens;
act('realTime');
const liveVisits = visitInstances.at(-1);
assert.equal(sent.at(-1).visits.mode,'live');
assert.equal(opens,openedBeforeLive);
act('visitSelect','row1');
assert.equal(sent.at(-1).visits.selected.actions[0].value,'Home');
assert.ok(!JSON.stringify(sent).includes('private-fixture'));
act('visitPrivacy','stale');
act('visitLink','example.test');
act('visitLink','stale');
assert.equal(liveVisits.calls.length,1);
act('visitPrivacy','selection1');
assert.equal(sent.at(-1).visits.selected.privateFields[0].value,'private-fixture');
act('visitPrivacy','selection1');
assert.ok(!sent.at(-1).visits.selected.privateFields);
act('visitPrivacy','selection1');
const revealed = sent.at(-1).visits;
events.pause();
const hiddenStart = sent.length - 1;
act('visitLink','field1');
events.resume();
liveVisits.publish(revealed);
assert.ok(!JSON.stringify(sent.slice(hiddenStart)).includes('private-fixture'));
act('visitLink','field1');
act('visitLink','action1');
assert.deepEqual(liveVisits.calls.splice(1),[
    ['visitPrivacy','selection1'],['visitPrivacy','selection1'],['visitPrivacy','selection1'],
    ['visitLink','field1'],['visitLink','action1']
]);
act('visitBack');
assert.equal(sent.at(-1).visits.selected,null);
act('visitOlder');
act('visitNewer');
act('visitRefresh');
assert.deepEqual(liveVisits.calls,[['visitSelect','row1'],['visitBack',''],['visitOlder',''],['visitNewer',''],['visitRefresh','']]);
act('visitAdvanced');
assert.equal(opens,openedBeforeLive);
const previous = metadata, count = opens;
session.setWebsite(model(3),owner);
assert.ok(previous.aborted);
assert.ok(liveVisits.disposed);
liveVisits.publish(liveVisits.data);
assert.equal(sent.at(-1).visits,null);
previous.finish(previous);
assert.ok(pages.at(-1).request.aborted);
pages.at(-1).options.success();
assert.equal(detail(),null);
assert.deepEqual(detailListeners,{});
act('detailGraph', section.id+'|static');
assert.equal(graphActions.length,3);
assert.ok(!JSON.stringify(sent).includes('never-bridge-this'));
act('report',group.items[0].id);
assert.equal(opens,count);
assert.ok(!sent.at(-1).catalog);
assert.ok(sent.at(-1).catalogBusy);
act('classic');
assert.equal(legacy,'report_composite');
handlers.close();
assert(!events.matomoAction);

for (const screen of ['reports','live','visits']) {
    const before = requests.length, opened = opens;
    context.exports.open(alloy);
    handlers.open();
    handlers.focus();
    act('ready');
    act('ready');
    assert.equal(sent.at(-1).start,screen);
    if (screen === 'reports') assert.ok(sent.at(-1).catalogBusy);
    assert.equal(sent.at(-1).seconds,5);
    if (screen === 'visits') {
        assert.equal(requests.length,before);
        assert.equal(sent.at(-1).visits.mode,'log');
        assert.equal(opens,opened);
        const log = visitInstances.at(-1);
        act('visitSegment');
        assert.equal(sent.at(-1).filterFailed,true);
        act('visitDate');
        assert.deepEqual(filters.slice(-2),['detailSegment','detailDate']);
        events.pause();
        handlers.focus();
        assert.equal(log.pauses,1);
        assert.equal(log.resumes,0);
        events.resume();
        assert.equal(log.resumes,1);
        assert.equal(sent.at(-1).filterFailed,false);
        assert.equal(requests.length,before);
        act('visitAdvanced');
        assert.equal(opens,opened);
        act('visitClose');
        assert.ok(log.disposed);
        assert.equal(sent.at(-1).visits,null);
    }
    assert.equal(requests.length,before+1);
    requests.at(-1).cb(null,{series:[]});
    assert.equal(!!timer,screen==='live');
    if (screen === 'live') {
        tick();
        const poll = requests.at(-1);
        act('realTime');
        assert.ok(poll.aborted);
        poll.cb(null,{visitors:999});
        act('refresh');
        events.pause();
        events.resume();
        assert.ok(!timer);
        assert.equal(requests.at(-1),poll);
        act('visitClose');
        assert.ok(timer);
    }
    act('start',screen === 'reports' ? 'live' : 'visits');
    assert.equal(!!timer,screen==='live','changing the next start leaves the current tab alone');
    handlers.close();
    assert.ok(!timer);
}
context.exports.open(alloy);
handlers.open();
act('ready');
const logoutVisits = visitInstances.at(-1);
owner = null;
handlers.accountChanged();
assert.ok(logoutVisits.disposed);
logoutVisits.publish(logoutVisits.data);
assert.equal(sent.at(-1).visits,null);
assert.equal(sent.at(-1).name,'');
handlers.close();
session.setWebsite(null,null);
context.exports.open(alloy);
handlers.open();
act('ready');
const before = opens;
act('visits');
assert.equal(opens,before);
assert(!sent.at(-1).name && !sent.at(-1).report);
handlers.close();
assert(!events.matomoAction);
console.log('Dashboard navigation, launch screens, single live poll, cancellation and logout passed');

// A closed legacy log must not fetch again when another screen changes dates.
const logSource = fs.readFileSync('app/controllers/visitor_log.js','utf8');
const listeners = new Map();
const logSession = {
    on(name, callback) { listeners.set(name, callback); },
    off(name, callback) {
        assert.equal(listeners.get(name), callback);
        listeners.delete(name);
    }
};
const log = {
    exports: {}, require(name) {
        if (name === 'session') return logSession;
        if (name === 'ui/emptydata') return function () {};
        throw Error(name);
    },
    $: {}, Alloy: {createCollection: () => ({on() {}})}
};
vm.runInNewContext(logSource, log);
log.registerEvents();
assert.equal(listeners.size, 3);
log.unregisterEvents();
assert.equal(listeners.size, 0);
console.log('Visitor log releases site, date and segment listeners');

const dashboard = fs.readFileSync('native/ios/Dashboard.swift','utf8');
assert.match(dashboard,/Menu \{ siteOptions \} label:/);
assert.match(dashboard,/Menu \{ periodOptions \} label:/);
assert.match(dashboard,/TextField\("Search sites"/);
assert.match(dashboard,/TextField\("Search reports and categories"/);
assert.match(dashboard,/Menu\("Choose site"/);
assert.match(dashboard,/Menu\("Period"/);
assert.doesNotMatch(dashboard,/panel = \.(sites|dates|options|appearance)/);
for (const name of ['Close','Back','Retry','Metric','Child','More','Date','Segment','Advanced']) {
    assert.ok(dashboard.includes('"detail' + name + '"'));
}
assert.ok(dashboard.includes('.accessibilityValue(Text(row.value))'));
// SwiftUI source contract. The provider owns the selected metric, even after filtering.
const card = dashboard.slice(dashboard.indexOf('private struct ReportCard:'), dashboard.indexOf('private struct VisitPage:'));
const tile = card.slice(card.indexOf('private func metricTile('), card.indexOf('private func reportRow('));
assert.match(dashboard, /let metricId: String\?/);
for (const fragment of ['section.metrics.isEmpty && section.rows.contains', 'let row = rows[index]',
    'if let metricId = row.metricId, !metricId.isEmpty', 'metricTile(row, metricId: metricId)',
    'Picker("Metric"', 'action("detailChild", section.id + "|" + row.child)', 'ReportGraph(section: section']) {
    assert.ok(card.includes(fragment), fragment);
}
for (const fragment of ['section.metric == metricId', 'action("detailMetric", section.id + "|" + metricId)',
    '.accessibilityLabel(Text(row.title))', '.accessibilityValue(Text(row.value))',
    '.accessibilityAddTraits(selected ? .isSelected : [])']) {
    assert.ok(tile.includes(fragment), fragment);
}
assert.doesNotMatch(tile, /query =|detailGraphMetric|detailChild/);
const visitView = dashboard.slice(dashboard.indexOf('private struct VisitPage:'),dashboard.indexOf('private struct Dashboard:'));
for (const name of ['Close','Back','Refresh','Older','Newer','Select','Date','Segment','Privacy','Link']) {
    assert.ok(visitView.includes('"visit' + name + '"'));
}
assert.doesNotMatch(visitView,/visitAdvanced|openURL/);
assert.match(visitView,/willResignActiveNotification/);
assert.match(visitView,/\.privacySensitive\(\)/);
assert.match(visitView,/message: Text\(verbatim: target.host\)/);
assert.ok(visitView.includes('action("visitLink", target.id)'));
assert.ok(visitView.includes('action("visitPrivacy", id)'));
assert.match(visitView,/Search loaded visits/);
assert.match(visitView,/selected.actions/);
assert.match(visitView,/visits.counters/);
const viewer = dashboard.slice(dashboard.indexOf('private struct ReportGraph:'), dashboard.indexOf('private struct ReportPage:'));
for (const fragment of ['"detailGraph", section.id + "|" + value', '"detailGraphMetric", section.id + "|" + choice',
    'Data(base64Encoded:', 'UIImage(data:', 'MagnifyGesture()', '.rotationEffect(', '.onTapGesture',
    '.accessibilityLabel(', 'Picker("Graph type"', 'Picker("Graph metric"', 'Button("Close"', 'Retry graph']) {
    assert.ok(viewer.includes(fragment), fragment);
}
assert.doesNotMatch(viewer, /\.sheet\(|\.fullScreenCover\(|print\(/);
assert.ok(dashboard.includes('if section.chartsEnabled != false { chart(rows) }'));
assert.ok(dashboard.includes('let graph: Graph?'));
const preferencesView = dashboard.slice(dashboard.indexOf('var more: some View'),dashboard.indexOf('func sheet('));
for (const label of ['Live refresh interval','Start screen','Appearance']) {
    assert.ok(preferencesView.includes('Picker("' + label + '"'));
}
assert.equal(preferencesView.match(/\.pickerStyle\(\.menu\)/g).length,3);
assert.doesNotMatch(dashboard.slice(dashboard.indexOf('func sheet(')), /Picker\(|case \.(dates|sites|appearance|options):/);
console.log('Dashboard catalog, anchored menus and preference picker checks passed');
