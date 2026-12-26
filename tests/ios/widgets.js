const assert = require('node:assert/strict');
const widgets = require('../../app/lib/iosWidgets');
let saved, client, post, tick;
const file = {
    exists: () => !!saved, read: () => ({text: saved}),
    write: value => { saved = value; return true; }
};
global.setInterval = fn => { tick = fn; return 1; };
global.Ti = {
    App: {addEventListener() {}},
    Filesystem: {directoryForSuite: () => 'group', getFile: () => file},
    Network: {createHTTPClient(options) {
        assert.equal(options.autoRedirect, false);
        return client = {
            status: 200, open(method, url) {
                assert.equal(method, 'POST');
                assert.equal(url, 'https://example.test/index.php');
            },
            setRequestHeader() {}, send(body) { post = new URLSearchParams(body); }
        };
    }}
};
const account = id => ({get: k => ({id, tokenAuth: 'test-only-sentinel', accessUrl: 'https://example.test/index.php'})[k]});
const site = {getSiteId: () => 1, getName: () => 'example.test'};
const now = Math.floor(Date.now()/1000);
const row = {city: 'Test City', countryCode: 'us', lastActionTimestamp: now, deviceType: 'smartphone',
    referrerName: 'Search', visitorId: 'forbidden', referrerUrl: 'https://test-only-sentinel'};
const response = [[{visitors: '1', visits: 2}], [row], {value: 42}, [], {value: 0}, [], {value: 50},
    [], {value: 100}, [row, {...row, deviceType: 'desktop'}, {...row, lastActionTimestamp: now - 310}]];
function deliver() {
    client.responseText = JSON.stringify(response);
    client.onload();
    return JSON.parse(saved);
}
widgets.select(site, account('a'));
const urls = post.getAll('urls[]');
assert.equal(urls.length, 10);
assert.match(urls[0], /lastMinutes=5/);
assert.match(urls[5], /period=range&date=last7/);
assert.equal(post.get('token_auth'), 'test-only-sentinel');
const a = deliver()['a:1'];
assert.equal(a.visitors, 1);
assert.equal(a.cityCount, 1);
assert.equal(a.places[0].total, 2);
assert.equal(a.places[0].phone, 1);
assert.equal(a.places[0].desktop, 1);
assert.equal(a.reports.today.total, 42);
assert.equal(a.reports.yesterday.total, 0);
assert.equal(a.reports.last30.total, 100);
assert.doesNotMatch(saved, /forbidden|test-only-sentinel|visitorId|token_auth|referrerUrl/);
response[0][0] = {visits: 3};
widgets.select(site, account('b'));
const b = deliver()['b:1'];
assert.deepEqual(b.places, []);
assert.equal(b.visitors, null);
assert.deepEqual(b.points, []);
widgets.select(site, account('c'));
widgets.clear(account('c'));
assert.deepEqual(Object.keys(deliver()), ['a:1','b:1']);
widgets.clear(account('a'));
assert.deepEqual(Object.keys(JSON.parse(saved)), ['b:1']);
console.log('Widget bridge OK');
// The same account can keep multiple sites up to date while the app is open.
widgets.select({getSiteId: () => 9, getName: () => 'https://second.test/?test-only-sentinel'}, account('b'));
response[0][0] = {visitors: 0, visits: 0};
response[9] = [];
assert.equal(deliver()['b:9'].name, 'second.test');
const before = Date.now;
Date.now = () => before() + 61000;
const requests = [];
const makeClient = Ti.Network.createHTTPClient;
Ti.Network.createHTTPClient = opts => {
    const xhr = makeClient(opts);
    xhr.send = body => requests.push(new URLSearchParams(body).get('urls[]'));
    return xhr;
};
tick();
assert.equal(requests.length, 2);
assert.deepEqual(requests.map(query => new URLSearchParams(query).get("idSite")), ["1", "9"]);
Date.now = before;
console.log('Multi-site refresh OK');
