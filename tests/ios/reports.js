// Offline tests for the report adapter. No device, account or server is needed.
const assert = require('node:assert/strict');
const reports = require('../../app/lib/mobileReports');
const now = Math.floor(Date.now() / 1000);
const site = {getSiteId: () => 1};
const fields = {accessUrl: 'https://analytics.example.test/index.php', tokenAuth: 'fixture'};
const account = {get: field => fields[field]};
const clients = [];
global.Ti = {Network: {createHTTPClient(options) {
    assert.equal(options.autoRedirect, false);
    assert.equal(options.validatesSecureCertificate, true);
    const client = {
        status: 200,
        open(verb, url) {
            assert.equal(verb, 'POST');
            assert.equal(url, fields.accessUrl);
        },
        setRequestHeader() {},
        send(body) {
            const params = new URLSearchParams(body);
            assert.equal(params.get('token_auth'), fields.tokenAuth);
            this.queries = params.getAll('urls[]').map(q => new URLSearchParams(q));
            clients.push(this);
        },
        abort() { this.aborted = true; },
        respond(rows) { this.responseText = JSON.stringify(rows); this.onload(); }
    };
    return client;
}}};
const dates = {};
for (let n = 1; n <= 14; n++) {
    dates['2025-01-' + String(n).padStart(2, '0')] = {nb_uniq_visitors: n};
}
const result = [
    {nb_visits: 80, nb_uniq_visitors: 50},
    {nb_pageviews: 100},
    [{label: '/path?ignored=1', nb_hits: 8}],
    [{label: 'Direct', nb_visits: 80}],
    [{visitors: 1, visits: 2}],
    [{lastActionTimestamp: now, city: 'City', deviceType: 'desktop', visitorId: 'excluded'},
     {lastActionTimestamp: now - 310, city: 'Old'}],
    dates
];
let calls = 0;
reports.fetch(account, site, 'last7', (error, report) => {
    assert.ifError(error);
    calls++;
    assert.equal(report.visitors, 50);
    assert.deepEqual(report.series, [8,9,10,11,12,13,14]);
    assert.equal(report.change, 25);
    assert.equal(report.live.visitors, 1);
    assert.equal(report.live.desktop, null);
    assert.equal(report.live.rows.length, 1);
    assert.equal(report.pages[0].label, '/path');
    assert.doesNotMatch(JSON.stringify(report), /excluded|ignored|fixture/);
});
clients[0].respond(result);
assert.equal(clients[1].queries[0].get('date'), '2025-01-01,2025-01-07');
clients[1].respond([{nb_uniq_visitors: 40}]);
assert.equal(calls, 1);
const handle = reports.fetch(account, site, 'today', () => assert.fail('Cancelled callback'));
handle.abort();
assert(clients[2].aborted);
clients[2].respond(result);
reports.fetch(account, site, 'last30', error => {
    assert(error);
    calls++;
});
fields.accessUrl = 'https://other.example.test';
clients[3].respond(result);
assert.equal(calls, 2);
console.log('Report adapter OK');
