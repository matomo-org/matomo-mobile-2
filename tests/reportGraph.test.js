// GPL-3.0-or-later. Offline transport and synthetic report metadata.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync('app/lib/reportGraph.js','utf8');
const base='index.php?module=API&method=ImageGraph.get&idSite=5&apiModule=Actions&apiAction=getPageUrls&period=day&date=';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
function fixture(staticUrl=base+'today', evolution=base+'last30') {
    const f={active:true, enabled:true, saves:0, calls:[], updates:0};
    const account={get:k=>({active:f.active,tokenAuth:'fixture',accessUrl:'https://example.invalid/index.php'})[k]};
    f.site={getSiteId:()=>5};
    const session={getAccount:()=>account,getWebsite:()=>f.site,getSegment:()=>({getDefinition:()=> 'countryCode==BR'})};
    const settings={areGraphsEnabled:()=>f.enabled,preferEvolutionGraphs:()=>!!f.evolution,
        setPreferEvolutionGraphs:v=>{f.evolution=v;},save:()=>f.saves++};
    const ctx={exports:{},require:name=>name==='alloy'?{createCollection:()=>({settings:()=>settings})}:{getLocale:()=> 'en'},
        Ti:{Utils:{base64encode:()=>png},Network:{createHTTPClient(options){
            const client={status:200,responseData:{length:24},options,
                open(method,url){this.method=method;this.url=url;},getResponseHeader:()=> 'image/png',
                setRequestHeader(){},send(body){this.params=new URLSearchParams(body);},
                abort(){this.aborted=true;this.onerror();}};
            f.calls.push(client);
            return client;
        }}}};
    vm.runInNewContext(source,ctx);
    f.api=ctx.exports.create(session,()=>f.updates++);
    f.view={metric:'visits',rows:[{title:'Visits'},{title:'Hits'}]};
    f.attach=()=>f.api.attach(f.view,{getImageGraphUrl:()=>staticUrl,getEvolutionImageGraphUrl:()=>evolution,
        hasDimension:()=>false,models:['visits','hits'].map(k=>({getSortOrder:()=>k}))});
    f.load=mode=>f.api.action(f.view,'detailGraph',mode);
    return f;
}
test('disabled, missing, malformed and single graph modes',()=>{
    const off=fixture();off.enabled=false;off.attach();
    assert.equal(off.view.chartsEnabled,false);
    assert.equal(off.view.graph,undefined);
    const missing=fixture('','bad?date=%ZZ');missing.attach();
    assert.equal(missing.view.graph,undefined);
    const one=fixture('',base+'last30');one.attach();
    assert.equal(one.view.graph.mode,'evolution');
    assert.equal(one.load('static'),false);
    assert.equal(one.calls.length,0);
});
test('load on demand, remember mode, preserve segment and server range',()=>{
    const f=fixture();f.attach();
    assert.equal(f.calls.length,0);
    f.load('evolution');
    const client=f.calls[0];
    assert.equal(client.method,'POST');
    assert.equal(client.url,'https://example.invalid/index.php');
    assert.equal(client.params.get('date'),'last30');
    assert.equal(client.params.get('segment'),'countryCode==BR');
    assert.equal(client.options.autoRedirect,false);
    assert.equal(f.saves,1);
    client.onload();
    assert.equal(f.view.graph.png,png);
    assert.doesNotMatch(JSON.stringify(f.view),/fixture|example.invalid|countryCode/);
    f.api.action(f.view,'detailGraphMetric','hits');
    assert.equal(f.calls[1].params.get('columns'),'hits');
    assert.equal(f.view.graph.png,'');
    f.calls[1].onerror();
    assert.equal(f.view.graph.error,true);
    assert.equal(f.view.rows.length,2);
});
test('ignore late completions, account changes and disposed views',()=>{
    const f=fixture();f.attach();f.load('static');f.load('evolution');
    assert.ok(f.calls[0].aborted);
    f.calls[0].onload();
    assert.equal(f.view.graph.busy,true);
    f.active=false;f.calls[1].onload();
    assert.equal(f.view.graph.png,'');
    f.api.dispose();
    assert.equal(f.load('static'),false);
});
test('never accept an oversized or non-image response or mismatched site',()=>{
    const wrong=fixture(base.replace('idSite=5','idSite=6')+'today','');
    wrong.attach();wrong.load('static');assert.equal(wrong.calls.length,0);
    for(const invalid of [{responseData:{length:200000}},{getResponseHeader:()=> 'text/html'},{status:500}]) {
        const f=fixture();f.attach();f.load('static');
        Object.assign(f.calls[0],invalid).onload();
        assert.equal(f.view.graph.error,true);
        assert.equal(f.view.graph.png,'');
    }
});
