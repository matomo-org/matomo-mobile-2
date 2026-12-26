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
const session = {
    getWebsite: () => site, getAccount: () => owner, resetSegment() {},
    setWebsite(value, account) { site=value; owner=account; handlers.websiteChanged(); },
    on(name, fn) { handlers[name] = fn; }, off() {}
};
const reports = {
    fetchLive(a,s,cb) {return this.fetch(a,s,'live-only',cb);},
    fetch(a,s,period,cb) {
    const job={a,s,period,cb,abort() {this.aborted=true;}};
    requests.push(job);
    return job;
}};
const context = {exports:{}, require(name) {
    if (name==="L") return key => key;
    if (name==='mobilePreferences') return preferences;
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
metadata.models = [rows, totals, entry('Hidden', true, 'API'), entry('Hidden', true, 'MultiSites')];
metadata.finish(metadata);
const group = sent.at(-1).catalog[0];
assert.equal(group.title,'Custom');
assert.equal(group.items.length,2);
assert.ok(!JSON.stringify(sent).includes('never-bridge-this'));
act('report',group.id);
assert.equal(legacy,'report_composite');
assert.equal(args.reportCategory,'Custom');
act('report',group.items[0].id);
assert.equal(legacy,'report_with_dimension');
assert.equal(args.report,rows);
act('report',group.items[1].id);
assert.equal(legacy,'report_without_dimension');
assert.equal(args.report,totals);
act('realTime');
assert.equal(legacy,'live_visitors');
const previous = metadata, count = opens;
session.setWebsite(model(3),owner);
assert.ok(previous.aborted);
previous.finish(previous);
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
        assert.equal(legacy,'visitor_log');
        assert.equal(opens,opened+1);
        handlers.blur();
        handlers.focus();
        assert.equal(opens,opened+1);
    }
    assert.equal(requests.length,before+1);
    requests.at(-1).cb(null,{series:[]});
    assert.equal(!!timer,screen==='live');
    act('start',screen === 'reports' ? 'live' : 'visits');
    assert.equal(!!timer,screen==='live','changing the next start leaves the current tab alone');
    handlers.close();
    assert.ok(!timer);
}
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
const preferencesView = dashboard.slice(dashboard.indexOf('var more: some View'),dashboard.indexOf('func sheet('));
for (const label of ['Live refresh interval','Start screen','Appearance']) {
    assert.ok(preferencesView.includes('Picker("' + label + '"'));
}
assert.equal(preferencesView.match(/\.pickerStyle\(\.menu\)/g).length,3);
assert.doesNotMatch(dashboard.slice(dashboard.indexOf('func sheet(')), /Picker\(|case \.(dates|sites|appearance|options):/);
console.log('Dashboard catalog, anchored menus and preference picker checks passed');
