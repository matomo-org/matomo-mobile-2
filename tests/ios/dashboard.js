// Exercise only state transitions with no credentials, network or sample traffic.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const events = {}, handlers = {}, requests = [], sent = [];
let site, owner, list, tick, legacy;
const win = {add() {}, addEventListener(name, fn) { handlers[name] = fn; }};
const session = {
    getWebsite: () => site, getAccount: () => owner, resetSegment() {},
    setWebsite(value, account) { site=value; owner=account; handlers.websiteChanged(); },
    on(name, fn) { handlers[name] = fn; }, off() {}
};
const reports = {fetch(a,s,period,cb) {
    const job={a,s,period,cb,abort() {this.aborted=true;}};
    requests.push(job);
    return job;
}};
const context = {exports:{}, require(name) {
    if (name==="L") return key => key;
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
}},setInterval(fn){tick=fn;return 1;},clearInterval(){}};
const model = n => ({getName:()=>String(n),getSiteId:()=>n});
const act = (action,value)=>events.matomoAction({action,value});
site=model(1);
owner={id:'account'};
vm.runInNewContext(fs.readFileSync('app/lib/iosDashboard.js','utf8'), context);
context.exports.open({
    createCollection() {return {fetchWebsites(_,params){list=params;}};},
    createController(name){return {open(){legacy=name;}};}
});
handlers.open();
assert.equal(requests[0].period,'last7');
act('period','yesterday');
assert(requests[0].aborted);
requests[0].cb(null,{stale:true});
assert(!sent.at(-1).report);
act('sites');
list.success({models:[site,model(2)]});
act('select','2');
assert(requests[1].aborted);
assert.equal(requests[2].s.getSiteId(),2);
assert.equal(requests[2].period,'yesterday');
requests[1].cb(null,{stale:true});
requests[2].cb(null,{visitors:null,series:[]});
assert.equal(sent.at(-1).selected,'2');
assert.equal(sent.at(-1).report.visitors,null);
act('live','1');
requests.at(-1).cb(true);
assert.equal(sent.at(-1).failed,true);
tick();
events.pause();
assert(requests.at(-1).aborted);
events.resume();
act('classic');
assert.equal(legacy,'report_composite');
session.setWebsite(null,null);
assert(!sent.at(-1).name && !sent.at(-1).report);
handlers.close();
assert(!events.matomoAction);
console.log('Dashboard period, site, stale request, live retry, pause, legacy route and logout passed');
