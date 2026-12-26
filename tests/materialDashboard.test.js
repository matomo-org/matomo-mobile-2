const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('dashboard cancels stale responses, isolates sites and cleans up on account removal', () => {
    const events = {}, sent = [], requests = [];
    const account = {get: k => k === 'id' ? 1 : true};
    const site = n => ({getName: () => 'Site ' + n, getSiteId: () => n});
    let selected = site(1);
    const accounts = {get: () => account, on: (_, fn) => events.remove = fn, off() {}};
    const modules = {
        session: {getWebsite: () => selected, getAccount: () => account,
            resetSegment() {}, setWebsite: s => selected = s},
        layout: {open() {}, close: () => events.close()},
        alloy: {Collections: {appAccounts: accounts}, createCollection: () => ({
            fetchWebsites: (_, callbacks) => callbacks.success({models: [site(2)]})
        })},
        mobileReports: {fetch: (_, s, period, callback) => {
            const req = {s, period, callback, abort() { this.cancelled = true; }};
            requests.push(req);
            return req;
        }}
    };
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
        {Ti, require: k => modules[k], exports: api, setTimeout, clearTimeout});
    let legacy = false;
    api.open(selected, account, () => legacy = true);
    const key = () => sent.at(-1).payload.key;
    const route = (action,value) => events.matomoReports({key:key(),action,value});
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
    assert.equal(selected.getSiteId(),2);
    route('ready');
    assert.equal(requests[2].period,'last30');
    route('legacy');
    assert.ok(legacy && requests[2].cancelled);
    events.focus();
    route('ready');
    events.remove(account);
    assert.equal(events.matomoReports,undefined);
    requests[3].callback(null,{visitors:3});
    assert.equal(sent.at(-1).action,'example.app.reports.close');
});
