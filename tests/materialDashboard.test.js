const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function dashboard(start = 'home', seconds = 60, matchingSession = true) {
    const events = {}, sent = [], requests = [];
    let time = 0, handle = 0, visits = 0;
    const timers = new Map();
    const account = {get: k => k === 'id' ? 1 : true};
    const site = n => ({getName: () => 'Site ' + n, getSiteId: () => n});
    let selected = site(1);
    const accounts = {get: () => account, on: (_, fn) => events.remove = fn, off() {}};
    const modules = {
        mobilePreferences: {
            getStart: () => start, getSeconds: () => seconds,
            setStart(value) { start = value; return true; },
            setSeconds(value) { seconds = value; return true; }
        },
        session: {getWebsite: () => selected, getAccount: () => matchingSession ? account : null,
            resetSegment() {}, setWebsite: s => selected = s},
        layout: {open() {}, close: () => events.close()},
        alloy: {Collections: {appAccounts: accounts}, createController: name => ({
            open() { assert.equal(name, 'visitor_log'); visits++; events.blur(); }
        }), createCollection: () => ({
            fetchWebsites: (_, callbacks) => callbacks.success({models: [site(2)]})
        })},
        mobileReports: {fetch: (_, s, period, callback) => {
            const req = {s, period, callback, abort() { this.cancelled = true; }};
            requests.push(req);
            return req;
        }}
    };
    modules.mobileReports.fetchLive = (a,s,callback) => modules.mobileReports.fetch(a,s,'liveOnly',callback);
    const Ti = {
        UI: {createView: () => ({add() {}, addEventListener: (k, f) => events[k] = f}),
            createButton: () => ({hide() {}, addEventListener() {}})},
        App: {id: 'example.app', Properties: {setString() {}, removeProperty() {}},
            addEventListener: (k, f) => events[k] = f, removeEventListener: k => delete events[k]},
        Android: {createIntent: opts => ({...opts, putExtra(k,v) {this[k] = JSON.parse(v);}}),
            currentActivity: {sendBroadcast: intent => sent.push(intent)}}
    };
    const api = {};
    vm.runInNewContext(fs.readFileSync('app/lib/materialDashboard.js','utf8'),
        {Ti, require: k => modules[k], exports: api, Date: {now: () => time},
            setTimeout(fn,delay) { timers.set(++handle,{fn,delay}); return handle; },
            clearTimeout(id) { timers.delete(id); }});
    let legacy = false;
    api.open(selected, account, () => legacy = true);
    const key = () => sent.at(-1).payload.key;
    const route = (action,value,tab) => events.matomoReports({key:key(),action,value,tab});
    return {events, sent, requests, key, route, account, visits: () => visits, site: () => selected,
        legacy: () => legacy, delays: () => [...timers.values()].map(t=>t.delay),
        elapse(ms) { time += ms; },
        tick() {
            assert.equal(timers.size,1);
            const [id,timer] = timers.entries().next().value;
            timers.delete(id);
            time += timer.delay;
            timer.fn();
        }};
}

test('dashboard cancels stale responses, isolates sites and cleans up on account removal', () => {
    const {events,sent,requests,key,route,account,site,legacy} = dashboard();
    route('ready');
    route('period','last30');
    assert.equal(requests[0].cancelled,true);
    requests[0].callback(null,{visitors:1});
    assert.equal(sent.at(-1).action,'example.app.reports.loading');
    requests[1].callback(null,{visitors:null});
    assert.equal(sent.at(-1).payload.data.visitors,null);
    route('sites');
    const previous = key();
    route('choose','0');
    assert.notEqual(key(),previous);
    assert.equal(site().getSiteId(),2);
    route('ready');
    assert.equal(requests[2].period,'last30');
    route('legacy');
    assert.ok(legacy() && requests[2].cancelled);
    events.focus();
    route('ready');
    events.remove(account);
    assert.equal(events.matomoReports,undefined);
    requests[3].callback(null,{visitors:3});
    assert.equal(sent.at(-1).action,'example.app.reports.close');
});

test('only the focused live tab polls, once per completed request', () => {
    const d = dashboard('live',5);
    const {events, sent, requests, route, delays} = d;
    assert.equal(sent[0].payload.tab,1);
    assert.equal(sent[0].payload.seconds,5);
    route('ready');
    route('ready');
    route('focus','yes');
    assert.equal(requests.length,1);
    requests[0].callback(null,{live:{}});
    assert.deepEqual(delays(),[5000]);
    route('focus','no');
    assert.deepEqual(delays(),[]);
    route('focus','yes');
    route('tab','',1);
    d.tick();
    assert.equal(requests[1].period,'liveOnly');
    route('refresh');
    assert.equal(requests.length,2);
    assert.deepEqual(delays(),[]);
    requests[1].callback(null,{visitors:0});
    assert.equal(sent.at(-1).action,'example.app.reports.liveResult');
    route('tab','',3);
    assert.deepEqual(delays(),[]);
    route('seconds','120');
    route('start','reports');
    assert.equal(sent.at(-1).payload.start,'reports');
    route('tab','',1);
    assert.deepEqual(delays(),[120000]);
    events.pause();
    assert.deepEqual(delays(),[]);
    d.elapse(150000);
    events.resume();
    events.resume();
    assert.deepEqual(delays(),[0]);
    d.tick();
    events.pause();
    assert.ok(requests[2].cancelled);
    const count = sent.length;
    requests[2].callback(null,{visitors:2});
    assert.equal(sent.length,count);
    events.resume();
    d.tick();
    requests[3].callback(new Error('offline'));
    assert.deepEqual(delays(),[120000]);
    events.close();
    assert.deepEqual(delays(),[]);
    assert.equal(events.resume,undefined);
    assert.equal(events.pause,undefined);
});

test('visitor log opens once for the selected session without fetching a dashboard', () => {
    const d = dashboard('visits');
    assert.equal(d.visits(),1);
    assert.equal(d.sent.length,0);
    assert.equal(d.requests.length,0);
    d.events.focus();
    assert.equal(d.visits(),1);
    assert.equal(d.sent[0].payload.tab,0);
    d.route('ready');
    d.route('visits');
    assert.equal(d.visits(),2);
    assert.ok(d.requests[0].cancelled);
    const other = dashboard('visits',60,false);
    assert.equal(other.visits(),0);
    assert.equal(other.sent[0].payload.tab,0);
    assert.equal(dashboard('reports').sent[0].payload.tab,2);
});
