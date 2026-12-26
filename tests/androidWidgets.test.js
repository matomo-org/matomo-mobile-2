// Run with node --test tests/androidWidgets.test.js. No network or Matomo credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const api = require('../app/lib/androidWidgets');
const visit = (device, time, city = 'A', countryCode = 'br') => ({
    city, countryCode, deviceTypeIcon: 'icons/'+device+'.png', lastActionTimestamp:time,
    visitorId:'private-id', actionDetails:['private-action'], referrerUrl:'private-url'
});

test('last five minutes, device classification, country grouping and sorting', () => {
    const r = api.cities([visit('desktop',699),visit('smartphone',700),visit('tablet',1000),
        visit('desktop',975,'A','pt'),visit('desktop',1001)],3,1000);
    assert.equal(r.partial,false);
    assert.equal(r.rows.length,2);
    assert.equal(r.rows[0].flag,'🇧🇷');
    assert.equal(r.rows[0].total,2);
    assert.deepEqual(r.sums,{phone:1,desktop:1,tablet:1,total:3});
    assert.doesNotMatch(JSON.stringify(r), /private/);
});
test('no misleading totals for unknown devices, missing rows, or truncated reports', () => {
    for (const rows of [[visit('tv',900)],[],Array(100).fill(visit('desktop',900))]) {
        const r = api.cities(rows,rows.length || 1,1000);
        assert.equal(r.partial,true);
        assert.equal(r.sums,null);
        assert.ok(r.rows.every(row => row.total === undefined));
    }
});
test('zero counts are real, missing values are not, history expires', () => {
    assert.equal(api.count('0'),0);
    for (const invalid of [null,undefined,'',false,'-1','12a']) assert.equal(api.count(invalid),null);
    assert.deepEqual(api.samples([[1,7],[290000,4]],310000,0),[[290000,4],[310000,0]]);
});
test('independent instances, private session, interval and late logout callback', () => {
    const files = {}, listeners = {}, calls = [];
    const account = {get:k => ({id:1,tokenAuth:'private-session'})[k]};
    const on = (names,fn) => names.split(' ').forEach(k => {listeners[k]=fn;});
    const session = {on,getAccount:()=>account};
    const adapter = {readWidgetReport(a,method,params,ok,bad) {
        assert.equal(a,account);
        calls.push({method,params,ok,bad});
    }};
    const Ti = {App:{addEventListener:on},Android:{},Filesystem:{getFile:(_,key)=>({
        exists:()=>true,getDirectoryListing:()=>Object.keys(files),deleteFile:()=>delete files[key],
        read:()=>({text:files[key]}),write:data=>{files[key]=data;}
    })}};
    const context = {exports:{},Ti,setInterval(){},clearInterval(){},setTimeout(){},
        require:k=>k==='session'?session:adapter};
    vm.runInNewContext(fs.readFileSync(require.resolve('../app/lib/androidWidgets'),'utf8'),context);
    context.exports.start({on,get:()=>account});
    for (const id of [3,5]) listeners.websiteChanged({getSiteId:()=>id,getName:()=> 'Site '+id});
    files.w1 = JSON.stringify({key:'1:3',rev:'a',live:true});
    files.w2 = JSON.stringify({key:'1:5',rev:'b',range:'2026-12-01,2026-12-04'});
    listeners.resume();
    assert.equal(calls[0].params.lastMinutes,5);
    assert.equal(calls[0].params.idSite,3);
    assert.equal(calls[1].params.idSite,5);
    assert.equal(calls[1].params.date,'2026-12-01,2026-12-04');
    calls[0].ok([{visitors:2,visits:3}]);
    calls[2].bad();
    assert.equal(JSON.parse(files['w1.data']).total,2);
    calls[1].ok({value:18});
    calls[3].ok([visit('desktop',1000)]);
    assert.equal(JSON.parse(files['w2.data']).total,18);
    assert.doesNotMatch(JSON.stringify(files),/private/);
    listeners.resume();
    listeners.remove(account);
    calls[4].ok([{visitors:0,visits:0}]);
    assert.deepEqual(Object.keys(files),['sites']);
});
