'use strict';
const assert = require('node:assert/strict');
const reports = require('../app/lib/mobileReports');
const account = {get: k => account[k], accessUrl:'https://example.invalid/', tokenAuth:'fixture'};
const site = {getSiteId: () => 2};
let client, result, calls;
global.Ti = {Network:{createHTTPClient: opts => client = {
    opts, open(method,url){ this.method=method; this.url=url; },
    setRequestHeader(){}, send(body){this.queries=new URLSearchParams(body).getAll('urls[]').map(q=>Object.fromEntries(new URLSearchParams(q)));},
    abort(){this.onerror();}, reply(data){ this.status=200; this.responseText=JSON.stringify(data); this.onload(); }
}}};
function start(period) {
    calls=0;
    return reports.fetch(account,site,period,(error,data)=>{calls++; result=error || data;});
}
for (const [period,span] of Object.entries({today:7,yesterday:8,last7:14,last30:60})) {
    start(period);
    assert.equal(client.method,'POST');
    assert.equal(client.url,account.accessUrl);
    assert.equal(client.opts.autoRedirect,false);
    assert.equal(client.queries[6].date,'last'+span);
    assert.ok(client.queries.every(q=>q.idSite==='2'));
    const series={};
    for(let i=0;i<span;i++) series[new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10)]={nb_uniq_visitors:i+1};
    const time=Math.floor(Date.now()/1000);
    const visit={lastActionTimestamp:time,deviceType:'smartphone',referrerType:'direct',city:'Example',countryCode:'br',visitorId:'private'};
    client.reply([{nb_visits:38,nb_uniq_visitors:12},{nb_pageviews:70},[{label:'/x?private',nb_hits:3}],
        [{label:'Direct',nb_visits:'7'}],[{visitors:1,visits:1}],[visit,{...visit,lastActionTimestamp:time-310}],series]);
    if(period.startsWith('last')){
        assert.equal(client.queries[0].date,'2026-01-01,'+Object.keys(series)[span/2-1]);
        client.reply([{nb_uniq_visitors:8}]);
        assert.equal(result.change,50);
    } else assert.equal(result.change,100);
    assert.equal(calls,1);
    assert.equal(result.visitors,12);
    assert.equal(result.series.length,period==='last30'?30:7);
    assert.equal(result.live.phone,1);
    assert.equal(result.live.rows.length,1);
    assert.equal(result.live.rows[0].source,'Direct');
    assert.equal(result.channels[0].value,7);
    assert.ok(!JSON.stringify(result).includes('private'));
}
start('last7');
client.reply([{nb_visits:0},null,null,null,null,null,null]);
assert.equal(result.visitors,null);
assert.equal(result.visits,0);
assert.equal(result.change,null);
assert.equal(result.live.visitors,null);
start('today').abort();
client.reply([]);
assert.equal(calls,0);
start('today');
client.reply({result:'error'});
assert.ok(result instanceof Error);
assert.equal(result.message,'Could not load Matomo reports.');
start('invalid');
assert.ok(result instanceof Error);
assert.equal(result.message,'Could not load Matomo reports.');
console.log('mobileReports OK');
