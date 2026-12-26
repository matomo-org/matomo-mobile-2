const assert = require('node:assert/strict');
const test = require('node:test');
const reports = require('../app/lib/mobileReports');
function start() {
    const state = {active:true, accessUrl:'https://example.invalid/', tokenAuth:'fixture', site:3};
    let client;
    global.Ti = {Network:{createHTTPClient: () => client = {
        status:200, open(){}, setRequestHeader(){}, abort(){this.onerror();},
        send(body) {
            state.queries = new URLSearchParams(body).getAll('urls[]').map(q => Object.fromEntries(new URLSearchParams(q)));
        }
    }}};
    state.calls = [];
    state.request = reports.fetchLive({get:k=>state[k]}, {getSiteId:()=>state.site},
        (err, data)=>state.calls.push({err, data}));
    state.reply = (counters, rows=[]) => {
        client.responseText = JSON.stringify([counters, rows]);
        client.onload();
    };
    return state;
}
test('periodic refresh skips all historical reports and treats zero as valid', () => {
    const s = start();
    assert.deepEqual(s.queries.map(q=>q.method), ['Live.getCounters','Live.getLastVisitsDetails']);
    assert.ok(s.queries.every(q=>q.idSite==='3'));
    assert.equal(s.queries[0].lastMinutes, '5');
    assert.equal(s.queries[1].doNotFetchActions, '1');
    s.reply([{visitors:0, visits:0}]);
    assert.equal(s.calls[0].data.visitors, 0);
    s.reply([{visitors:99}]);
    assert.equal(s.calls.length, 1);
});
test('reject stale results after changes in account or site', () => {
    for (const change of [{active:false},{site:9},{tokenAuth:'new'}]) {
        const s = Object.assign(start(), change);
        s.reply([{visitors:1}]);
        assert.ok(s.calls[0].err);
        assert.equal(s.calls[0].data, undefined);
    }
});
test('a missing counter is not zero and cancellation never updates the view', () => {
    const s = start();
    s.reply({result:'error'});
    assert.ok(s.calls[0].err);
    const t = start();
    t.request.abort();
    t.reply([{visitors:1}]);
    assert.equal(t.calls.length, 0);
});
