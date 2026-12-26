const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function dashboard(start = 'home', seconds = 60, matchingSession = true, siteList = null) {
    const events = {}, sent = [], requests = [];
    let time = 0, handle = 0;
    const timers = new Map();
    const account = {get: k => k === 'id' ? 1 : true};
    const site = n => ({getName: () => 'Site ' + n, getSiteId: () => n});
    let selected = site(1);
    const accounts = {get: () => account, on: (_, fn) => events.remove = fn, off() {}};
    const collections = [], opened = [];
    function metadata() {
        const handlers = {};
        const collection = {
            on(k,fn) { handlers[k]=fn; }, off(k) { delete handlers[k]; },
            fetchAllReports(owner,website) { assert.equal(owner,account); assert.equal(website,selected); },
            abortRunningRequests() { this.aborted=true; },
            fail() { handlers.error?.(); },
            finish(models) { this.models=models; handlers.reset?.(); }
        };
        collections.push(collection);
        return collection;
    }
    const providers = [], filters = [], visitors = [];
    const modules = {
        nativeVisits: {create(owner,publish) {
            assert.equal(owner,modules.session);
            const instance = {
                publish, actions:[], pauses:0, resumes:0,
                open(mode) {
                    this.state={mode,busy:false,error:false,period:'Today',segment:'',canOlder:true,
                        canNewer:false,counters:[],rows:[{id:'1',title:'Demo',subtitle:'Page',time:'12:00'}],
                        selected:null};
                    publish(this.state);
                },
                action(name,value) {
                    this.actions.push([name,value]);
                    if(name==='visitClose') publish(null);
                },
                pause() { this.pauses++; },
                resume() { this.resumes++; publish(this.state); },
                dispose() { this.disposed=true; publish(null); }
            };
            visitors.push(instance);
            return instance;
        }},
        nativeReports: {create(owner,publish) {
            assert.equal(owner,modules.session);
            const instance = {
                publish, actions:[],
                open(title,models) {
                    this.models=models;
                    publish({title,busy:true,error:false,canBack:false,sections:[]});
                },
                action(name,value) {
                    this.actions.push([name,value]);
                    if(name==='detailClose') publish(null);
                },
                dispose() { this.disposed=true; publish(null); }
            };
            providers.push(instance);
            return instance;
        }},
        reportFilters: {open(owner,action) {
            assert.equal(owner,modules.session);
            assert.equal(sent.at(-1).action,'example.app.reports.close');
            filters.push(action);
            if(filters.fail) return false;
            events.blur();
            return true;
        }},
        mobilePreferences: {
            getStart: () => start, getSeconds: () => seconds,
            setStart(value) { start = value; return true; },
            setSeconds(value) { seconds = value; return true; }
        },
        session: {getWebsite: () => selected, getAccount: () => matchingSession ? account : null,
            on(key,fn) { events[key]=fn; }, off(key) { delete events[key]; },
            resetSegment() {}, setWebsite(s) { selected=s; events.websiteChanged?.(); }},
        layout: {open() {}, close: () => events.close()},
        alloy: {Collections: {appAccounts: accounts}, createController: (name,args) => ({
            open() { opened.push({name,args}); events.blur(); }
        }), createCollection: name => name==='piwikReports' ? metadata() : ({
            fetchWebsites: (_, callbacks) => {
                const models = siteList ? siteList() : [site(2)];
                if (models) callbacks.success({models});
                else callbacks.error();
            }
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
    return {session:modules.session, providers, filters, collections, opened, events, sent, requests, key, route, account, visitors, site: () => selected,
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
    assert.equal(d.sent[0].payload.visits,null);
    d.route('ready');
    d.route('ready');
    assert.equal(d.visitors.length,1);
    const p=d.visitors[0];
    assert.equal(p.state.mode,'log');
    assert.equal(d.sent.at(-1).action,'example.app.reports.visitorState');
    assert.deepEqual(d.sent.at(-1).payload,{key:d.key(),visits:p.state});
    assert.equal(d.requests.length,0);
    assert.equal(d.opened.length,0);
    d.route('visitClose');
    assert.ok(p.disposed);
    assert.equal(d.sent.at(-2).payload.visits,null);
    assert.equal(d.requests.length,1);
    d.route('visits');
    assert.equal(d.visitors.length,2);
    assert.ok(d.requests[0].cancelled);
    d.route('visitClose');
    assert.equal(d.opened.length,0);
    d.events.blur();
    d.events.focus();
    d.route('ready');
    assert.equal(d.visitors.length,2);
    const other = dashboard('visits',60,false);
    other.route('ready');
    assert.equal(other.visitors.length,0);
    assert.equal(other.sent[0].payload.tab,0);
    assert.equal(dashboard('reports').sent[0].payload.tab,2);
});

test('catalog sends labels only and routes original models and categories', () => {
    const model = (module,dim) => ({getModule:()=>module,getAction:()=>dim?'getRows':'get',
        getReportName:()=>'Custom',get:()=> 'Dashboard',hasDimension:()=>dim,parameters:{private:true}});
    const rows=[model('API'),model('MultiSites'),model('Plugin',true),model('Plugin',false)];
    for (const [action,index,name] of [['report','0','report_with_dimension'],['report','1','report_without_dimension'],
        ['category','0','report_composite']]) {
        const d=dashboard('reports');
        d.route('ready');
        d.requests[0].callback(new Error('offline'));
        d.route('catalog');
        d.collections[0].finish(rows);
        const item={name:'Custom',category:'Dashboard'};
        assert.deepEqual(d.sent.at(-1).payload.items,[item,item]);
        d.route('report','-1');
        d.route(action,index);
        assert.equal(d.opened.length,0);
        assert.equal(d.providers.length,1);
        assert.deepEqual(Array.from(d.providers[0].models),action==='category'?rows.slice(2):[rows[2+Number(index)]]);
        assert.deepEqual(d.sent.at(-1).payload,{key:d.key(),detail:{
            title:action==='category'?'Dashboard':'Custom',busy:true,error:false,canBack:false,sections:[]}});
        d.route('detailAdvanced');
        assert.ok(d.providers[0].disposed);
        assert.equal(d.opened.length,1);
        assert.equal(d.opened[0].name,name);
        if(action==='report') assert.equal(d.opened[0].args.report,rows[2+Number(index)]);
        if(action==='category') assert.equal(d.opened[0].args.reportCategory,'Dashboard');
    }
});

test('catalog retries errors and timeout and ignores late results after switching sites', () => {
    const d=dashboard('reports');
    d.route('ready');
    d.route('catalog');
    d.collections[0].fail();
    assert.equal(d.sent.at(-1).payload.error,true);
    d.route('catalog');
    d.tick();
    assert.ok(d.collections[1].aborted);
    d.route('catalog');
    d.collections[2].finish([]);
    assert.deepEqual(d.sent.at(-1).payload.items,[]);
    d.route('catalog');
    d.route('sites');
    d.route('choose','0');
    const count=d.sent.length;
    d.collections[3].finish([]);
    assert.equal(d.sent.length,count);
    assert.ok(d.collections[3].aborted);
    const other=dashboard('reports',60,false);
    other.route('catalog');
    assert.equal(other.collections.length,0);
});

test('native site selection uses identity, clears stale choices on failure and retains browse', () => {
    let models = ['2','1'].map(id => ({getName: () => 'Demo', getSiteId: () => id}));
    const d = dashboard('home',60,true,() => models);
    d.route('ready');
    d.route('sites');
    assert.deepEqual(d.sent.at(-1).payload,{key:d.key(),selected:1,sites:['Demo','Demo']});
    models = null;
    d.route('sites');
    assert.deepEqual(d.sent.at(-1).payload,{key:d.key(),selected:-1,sites:[]});
    d.route('choose','0');
    assert.equal(d.site().getSiteId(),1);
});

test('Android dashboard uses secure native dialogs for all five single-choice pickers', () => {
    const java = fs.readFileSync('app/platform/android/java/org/piwik/mobile2/dashboard/Dashboard.java','utf8');
    assert.doesNotMatch(java,/BottomSheet/i);
    assert.match(java,/new AlertDialog\.Builder/);
    assert.match(java,/setSingleChoiceItems\(labels,selected/);
    assert.match(java,/popup\.getWindow\(\).addFlags\(WindowManager.LayoutParams.FLAG_SECURE\)/);
    for (const method of ['sites','periods','intervals','startScreen','appearance']) {
        const block = java.split('void '+method+'(')[1].split('\n    }')[0];
        assert.match(block,/choose\(/,method);
        if (method==='sites') assert.match(block,/request\("browse"/);
    }
});

function reportDashboard() {
    const d=dashboard('reports');
    assert.equal(d.sent[0].payload.detail,null);
    d.route('ready');
    d.route('catalog');
    d.collections[0].finish(['One','Two','One'].map(category=>({
        getModule:()=> 'Plugin',getAction:()=> 'get',getReportName:()=> 'Report',get:()=>category
    })));
    d.route('category','0');
    assert.equal(d.providers[0].models.length,2);
    return d;
}

test('detail events use string identifiers and obsolete providers cannot publish',()=>{
    const d=reportDashboard(), p=d.providers[0];
    const actions=[['detailFocus','a'],['detailMetric','a|count'],['detailChild','a|3'],['detailMore','a'],['detailLess','a'],
        ['detailRetry',''],['detailBack',''],['detailClose','']];
    actions.forEach(([name,value])=>d.route(name,value));
    assert.deepEqual(p.actions,actions);
    assert.ok(p.disposed);
    assert.equal(d.sent.at(-1).payload.detail,null);
    d.route('report','1');
    const count=d.sent.length;
    p.publish({title:'stale'});
    assert.equal(d.sent.length,count);
    d.events.remove(d.account);
    assert.ok(d.providers[1].disposed);
});

test('filters hide the native overlay and restore the latest detail on ready, including failed launches',()=>{
    for(const action of ['detailDate','detailSegment']) {
        for(const fail of [true,false]) {
            const d=reportDashboard(), p=d.providers[0], previous=d.key();
            d.filters.fail=fail;
            d.route(action);
            assert.equal(d.filters[0],action);
            const count=d.sent.length;
            const detail={title:'Updated',busy:false,error:false,canBack:true,sections:[]};
            p.publish(detail);
            assert.equal(d.sent.length,count);
            if(!fail) d.events.focus();
            assert.notEqual(d.key(),previous);
            d.events.matomoReports({key:previous,action:'detailClose'});
            d.route('ready');
            assert.deepEqual(d.sent.filter(i=>i.action.endsWith('.detail')).at(-1).payload,{key:d.key(),detail});
            assert.equal(p.actions.length,0);
            d.events.close();
            assert.ok(p.disposed);
        }
    }
});

test('a provider closing on a changed session clears the previous native report',()=>{
    const d=reportDashboard(), p=d.providers[0];
    d.session.setWebsite({});
    const count=d.sent.length;
    p.publish({title:'stale'});
    assert.equal(d.sent.length,count);
    p.publish(null);
    assert.equal(d.sent.length,count+1);
    assert.deepEqual(d.sent.at(-1).payload,{key:d.key(),detail:null});
    assert.ok(p.disposed);
});

test('graphs load only on demand, route mode and summary choices and ignore stale sessions',()=>{
    const d=reportDashboard(), p=d.providers[0];
    const graph={staticAvailable:true,evolutionAvailable:true,mode:'static',busy:false,error:false,
        metric:'visits',choices:[{id:'visits',title:'Visits'}]};
    const publish=()=>p.publish({title:'One',busy:false,error:false,canBack:false,
        sections:[{id:'s1',chartsEnabled:false,graph}]});
    publish();
    assert.deepEqual(p.actions,[]);
    assert.equal(d.sent.at(-1).payload.detail.sections[0].graph.png,undefined);
    d.route('detailGraph','s1|static');
    graph.busy=true;
    publish();
    graph.busy=false;
    graph.error=true;
    publish();
    d.route('detailGraph','s1|static');
    d.route('detailGraph','s1|evolution');
    d.route('detailGraphMetric','s1|visits');
    graph.mode='evolution';
    graph.error=false;
    graph.png='iVBORw0KGgo=';
    publish();
    assert.deepEqual(d.sent.at(-1).payload.detail.sections[0],{id:'s1',chartsEnabled:false,graph});
    d.session.setWebsite({});
    const count=d.sent.length;
    d.route('detailGraph','s1|static');
    d.route('detailGraphMetric','s1|other');
    publish();
    assert.equal(d.sent.length,count);
    assert.deepEqual(p.actions,[['detailGraph','s1|static'],['detailGraph','s1|static'],
        ['detailGraph','s1|evolution'],['detailGraphMetric','s1|visits']]);
});

test('Android graph viewer uses secure native controls and honors optional chart flags',()=>{
    const java=fs.readFileSync('app/platform/android/java/org/piwik/mobile2/dashboard/Dashboard.java','utf8');
    const graph=java.split('Bitmap graphBitmap(')[1].split('void renderSection(')[0];
    for(const feature of ['FLAG_SECURE','ScaleGestureDetector','onSizeChanged','rotateGraph',
        'setContentDescription','detailGraphMetric','detailGraph','choose(','image/png'])
        assert.ok(graph.includes(feature),feature);
    assert.ok(java.includes('section.optBoolean("chartsEnabled",true) && max>0'));
    assert.doesNotMatch(graph,/Log[.]|System[.]out|WebView/);
});

test('native live visitors own polling until close and route timeline and page actions',()=>{
    const d=dashboard('live',5);
    d.route('ready');
    d.route('focus','yes');
    d.requests[0].callback(null,{live:{}});
    assert.deepEqual(d.delays(),[5000]);
    d.route('liveVisitors');
    const p=d.visitors[0];
    assert.equal(p.state.mode,'live');
    assert.equal(d.opened.length,0);
    d.route('refresh');
    d.route('focus','yes');
    assert.deepEqual(d.delays(),[]);
    assert.equal(d.requests.length,1);
    const actions=[['visitSelect','1'],['visitBack',''],['visitOlder',''],['visitNewer',''],['visitRefresh','']];
    actions.forEach(([name,value])=>d.route(name,value));
    assert.deepEqual(p.actions,actions);
    const selected={title:'Demo',fields:[{title:'Device',value:'Tablet'}],actions:[{title:'View',value:'Page'}]};
    p.publish({...p.state,selected,counters:[{title:'Visits',value:'1'}]});
    assert.deepEqual(d.sent.at(-1).payload.visits.selected,selected);
    d.events.pause();
    d.events.pause();
    const count=d.sent.length;
    p.publish(p.state);
    assert.equal(d.sent.length,count);
    d.events.resume();
    d.events.resume();
    assert.equal(p.pauses,1);
    assert.equal(p.resumes,1);
    assert.deepEqual(d.delays(),[]);
    d.route('visitClose');
    assert.deepEqual(d.delays(),[5000]);
    assert.equal(d.sent.at(-1).payload.visits,null);
    p.publish(p.state);
    assert.equal(d.sent.at(-1).payload.visits,null);
});

test('visitor filters suspend through modal dismissal and restore on ready even if launch fails',()=>{
    for(const action of ['visitDate','visitSegment']) {
        const d=dashboard('visits');
        d.route('ready');
        const p=d.visitors[0], old=d.key();
        d.filters.fail=action==='visitSegment';
        d.route(action);
        assert.equal(d.filters[0],action==='visitDate'?'detailDate':'detailSegment');
        assert.equal(p.pauses,1);
        if(!d.filters.fail) d.events.focus();
        assert.notEqual(d.key(),old);
        assert.equal(d.sent.at(-1).payload.visits.mode,'log');
        assert.deepEqual(d.sent.at(-1).payload.visits.rows,[]);
        d.events.matomoReports({key:old,action:'visitClose'});
        d.route('ready');
        assert.equal(p.resumes,1);
        assert.equal(d.requests.length,0);
        assert.deepEqual(d.sent.at(-1).payload.visits,p.state);
    }
});

test('visitor state is discarded on site switch, logout and removal during filtering',()=>{
    for(const change of ['site','logout','filter']) {
        const d=dashboard('visits');
        d.route('ready');
        const p=d.visitors[0];
        if(change==='filter') d.route('visitDate');
        if(change==='site') d.session.setWebsite({});
        else d.events.remove(d.account);
        assert.ok(p.disposed);
        assert.equal(d.events.matomoReports,undefined);
        const count=d.sent.length;
        p.publish(p.state);
        assert.equal(d.sent.length,count);
    }
});

test('visitor screen pauses across backgrounded filter and account changes close it immediately',()=>{
    const d=dashboard('visits');
    d.route('ready');
    const p=d.visitors[0];
    d.route('visitSegment');
    d.events.pause();
    d.events.focus();
    d.route('ready');
    assert.equal(p.resumes,0);
    d.events.resume();
    assert.equal(p.pauses,1);
    assert.equal(p.resumes,1);
    d.session.getAccount=()=>null;
    d.events.accountChanged();
    assert.ok(p.disposed);
    assert.equal(d.events.websiteChanged,undefined);
    assert.equal(d.events.accountChanged,undefined);
    assert.equal(d.sent.at(-1).action,'example.app.reports.close');
});

test('visitor privacy is row scoped and only current link handles reach the provider',()=>{
    const d=dashboard('visits');
    d.route('ready');
    const p=d.visitors[0];
    const selected={id:'row-1',title:'Demo',hasPrivate:true,
        fields:[{title:'Referrer',value:'Page',host:'example.invalid',link:'ref'}],
        actions:[{title:'View',value:'Page',host:'example.invalid',link:'page'}]};
    p.state.selected=selected;
    p.publish(p.state);
    d.route('visitPrivacy','old');
    d.route('visitLink','example.invalid');
    assert.deepEqual(p.actions,[]);
    d.route('visitPrivacy','row-1');
    selected.privateFields=[{title:'Demo field',value:'Synthetic'}];
    p.publish(p.state);
    assert.deepEqual(d.sent.at(-1).payload.visits.selected.privateFields,selected.privateFields);
    d.route('visitLink','ref');
    d.route('visitLink','page');
    d.route('visitPrivacy','row-1');
    p.publish(p.state);
    assert.deepEqual(d.sent.at(-1).payload.visits.selected.privateFields,[]);
    d.route('visitPrivacy','row-1');
    p.publish(p.state);
    d.events.pause();
    assert.equal(d.sent.at(-1).action,'example.app.reports.visitorMask');
    assert.deepEqual(d.sent.at(-1).payload,{key:d.key()});
    d.route('visitLink','ref');
    d.route('visitPrivacy','row-1');
    d.events.resume();
    // Even a stale provider snapshot must not restore a previous reveal.
    assert.deepEqual(d.sent.at(-1).payload.visits.selected.privateFields,[]);
    p.publish({...p.state,selected:{id:'row-2',title:'Other',fields:[],actions:[]}});
    d.route('visitLink','page');
    d.route('visitPrivacy','row-1');
    assert.deepEqual(p.actions,[['visitPrivacy','row-1'],['visitLink','ref'],['visitLink','page'],
        ['visitPrivacy','row-1'],['visitPrivacy','row-1']]);
});

test('native visitor controls mask on activity pause and confirm host before sending a handle',()=>{
    const java=fs.readFileSync('app/platform/android/java/org/piwik/mobile2/dashboard/Dashboard.java','utf8');
    const controls=java.split('final Application.ActivityLifecycleCallbacks privacyLifecycle')[1].split('void reportBack()')[0];
    for(const part of ['onActivityPaused','maskVisitor();','selected.remove("privateFields")',
        'request("visitPrivacy",id)','setStateDescription','setContentDescription','showPopup(dialog(',
        'setMessage("Destino: "+hostname)','setNegativeButton("Cancelar",null)','visitorState==owner'])
        assert.ok(controls.includes(part),part);
    const confirm=controls.split('void confirmVisitLink(')[1].split('void visitorItems(')[0];
    assert.ok(confirm.indexOf('setPositiveButton')>=0);
    assert.ok(confirm.indexOf('request("visitLink",handle)')>confirm.indexOf('setPositiveButton'));
    assert.ok(!java.includes('visitAdvanced'));
    assert.ok(!fs.readFileSync('app/lib/materialDashboard.js','utf8').includes('visitAdvanced'));
});

test('flat metric tiles use the section and metric handles even with duplicate titles',()=>{
    const d=reportDashboard(), p=d.providers[0];
    const section={id:'summary',title:'Activity',date:'Today',metric:'visits',metrics:[],
        rows:[{title:'Total',value:'10',child:'',metricId:'visits'},
              {title:'Total',value:'7',child:'',metricId:'users'},
              {title:'Note',value:'Demo',child:''}],more:false,error:false};
    const publish=()=>p.publish({title:'Report',busy:false,error:false,canBack:false,sections:[section]});
    publish();
    const shown=d.sent.at(-1).payload.detail.sections[0];
    assert.deepEqual(shown,section);
    assert.deepEqual(p.actions,[]);
    d.route('detailMetric',shown.id+'|'+shown.rows[1].metricId);
    assert.deepEqual(p.actions,[['detailMetric','summary|users']]);
    assert.equal(shown.metric,'visits');
    section.metric='users';
    publish();
    assert.equal(d.sent.at(-1).payload.detail.sections[0].metric,'users');
});

test('Android flat tiles expose selected state and keep filtering, graphs and dimensional drilldown',()=>{
    const java=fs.readFileSync('app/platform/android/java/org/piwik/mobile2/dashboard/Dashboard.java','utf8');
    const tile=java.split('MaterialButton metricTile(')[1].split('void renderSection(')[0];
    for(const part of ['request("detailMetric",sectionId+"|"+metricId)','setSelected(selected)',
        'setStateDescription(selected?', 'setContentDescription(title+', 'setEnabled(!busy)'])
        assert.ok(tile.includes(part),part);
    const section=java.split('void renderSection(')[1].split('void catalog(')[0];
    for(const part of ['flat=metrics.length()==0','flat && !row.isNull("metricId")',
        'if(!metricId.isEmpty())','metricId.equals(current)','inlineGraph(panel,section,busy)',
        'request("detailChild",id+"|"+child)','pickMetric(section)'])
        assert.ok(section.includes(part),part);
    assert.ok(section.includes('contains(term)') && section.indexOf('contains(term)')<section.indexOf('line=metricTile('));
});
