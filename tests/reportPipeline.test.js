// GPL-3.0-or-later. Exercise the production parser, including subtable metadata.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const {EventEmitter} = require('node:events');
const source = file => fs.readFileSync('app/'+file+'.js','utf8');

test('processed reports reach native cards with their site, segment and nested rows',()=>{
    const ctx = {exports:{},_:{extend:Object.assign,clone:x=>({...x}),isArray:Array.isArray,
        isNull:x=>x===null,isUndefined:x=>x===undefined,isObject:x=>x===Object(x)}};
    vm.runInNewContext(source('models/piwikProcessedReport'),ctx);
    const def=ctx.exports.definition;
    const Row=def.extendModel(function Row(attrs){this.get=k=>attrs[k];});
    const Page=def.extendCollection(function Page(){});
    const requests=[];
    const Alloy={createCollection(name){
        if(name==="AppSettings") return {settings:()=>({areGraphsEnabled:()=>true,preferEvolutionGraphs:()=>false})};
        assert.equal(name,'piwikProcessedReport');
        const page=new Page();
        page.abortRunningRequests=()=>{};
        page.fetch=options=>requests.push({options,resolve(response){
            page.models=page.parse(response).map(attrs=>new Row(attrs));
            page.length=page.models.length;
            options.success(page,response);
        }});
        return page;
    }};
    const graph={exports:{},require:()=>Alloy};
    vm.runInNewContext(source("lib/reportGraph"),graph);
    const bridge={exports:{},require:name=>name==="reportGraph" ? graph.exports : Alloy};
    vm.runInNewContext(source('lib/nativeReports'),bridge);
    const segment={}, account={get:()=>null},site={id:12};
    const session=Object.assign(new EventEmitter(),{getAccount:()=>account,getWebsite:()=>site,
        getReportDate:()=>null,getSegment:()=>segment});
    let state;
    const api=bridge.exports.create(session,value=>{state=value;});
    const model={getSortOrder:()=> 'nb_visits',getModule:()=> 'Actions',getAction:()=> 'getPageUrls',
        getReportName:()=> 'Pages',hasParameters:()=>true,getParameters:()=>({idSite:99,custom:7})};
    api.open('Traffic',[model]);
    const first=requests.shift();
    assert.equal(first.options.params.idSite,12);
    assert.equal(first.options.params.custom,7);
    assert.equal(first.options.segment,segment);
    first.resolve({metadata:{module:'Actions',actionToLoadSubTables:'getPageUrls'},
        prettyDate:'Today',columns:{label:'Page',nb_visits:'Visits'},
        reportData:[{label:'Home',nb_visits:0}],reportMetadata:[{idsubdatatable:34}]});
    const card=state.sections[0];
    assert.equal(card.rows[0].value,'0');
    assert.equal(card.rows[0].chartValue,0);
    assert.equal(card.rows[0].child,'34');
    api.action('detailChild',card.id+'|34');
    const child=requests.shift();
    assert.equal(String(child.options.params.idSubtable),'34');
    child.resolve({reportData:[{label:'About',nb_visits:3}],columns:{nb_visits:'Visits'}});
    assert.equal(state.sections[0].rows[0].title,'About');
    api.action('detailBack');
    assert.equal(state.sections[0].rows[0].title,'Home');
    api.open('Summary',[model]);
    requests.shift().resolve({reportData:{nb_visits:0,bounce_rate:'5%'},columns:{nb_visits:'Visits',bounce_rate:'Bounce rate'}});
    assert.equal(state.sections[0].rows[1].value,'5%');
    assert.ok(state.sections[0].rows.every(row=>row.chartValue===undefined));
    api.dispose();
});
