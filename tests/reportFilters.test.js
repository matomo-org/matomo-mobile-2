// GPL-3.0-or-later
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
function fixture() {
    const state = {account:{get:()=>true},site:{},date:null,events:[]};
    const session = {
        getAccount:()=>state.account, getWebsite:()=>state.site, getReportDate:()=>state.date,
        setReportDate:value=>{ state.date=value; state.events.push('date'); },
        setSegment:value=>state.events.push(value)
    };
    const context = {exports:{}, require(name) {
        if (name === 'nativeReportSegment') return {open(source, choose) {
            assert.equal(source, session);
            state.choose = choose;
            return true;
        }};
        if (name === 'report/date') return require('../app/lib/report/date');
        if (name === 'nativeReportDate') return {open(params, choose, owner) {
            assert.equal(owner, session);
            state.params = params;
            state.choose = choose;
            return true;
        }};
        assert.fail('Unexpected dependency ' + name);
    }};
    vm.runInNewContext(fs.readFileSync('app/lib/reportFilters.js','utf8'),context);
    state.open = action=>context.exports.open(session,action);
    return state;
}
test('custom date range round trips through the native chooser',()=>{
    const s=fixture();
    assert.ok(s.open('detailDate'));
    assert.equal(s.params.date,'today');
    s.choose('range','2026-01-01,2026-01-12');
    s.open('detailDate');
    assert.equal(s.params.period,'range');
    assert.equal(s.params.date,'2026-01-01,2026-01-12');
    s.choose('unsupported','today');
    assert.deepEqual(s.events,['date']);
});
test('a newer report date or deactivated account invalidates pending date selection',()=>{
    const s=fixture();
    s.open('detailDate');
    s.date = new (require('../app/lib/report/date'))();
    s.choose('day','yesterday');
    s.open('detailDate');
    s.account.get = () => false;
    s.choose('week','today');
    assert.equal(s.open('detailDate'),false);
    assert.deepEqual(s.events,[]);
});
test('clearing a segment notifies observers and cancellation does nothing',()=>{
    const s=fixture(), segment={};
    s.open('detailSegment');
    s.choose({segment});
    s.choose(null);
    s.choose({});
    s.choose({segment:null});
    assert.deepEqual(s.events,[segment,null]);
});
test('ignore filters returned after a site change or logout',()=>{
    const s=fixture();
    s.open('detailDate');
    s.site={};
    s.choose('day','today');
    s.open('detailSegment');
    s.account=null;
    s.choose({segment:{}});
    assert.equal(s.open('detailDate'),false);
    assert.deepEqual(s.events,[]);
});
