// GPL-3.0-or-later
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const strings=require('../app/lib/i18n/en');
const ctx={exports:{},String:Object.assign(v=>String(v),{format:(s,v)=>s.replace('%s',v)}),require:name=>{
    assert.equal(name,'L');
    return key=>{assert.ok(strings[key],key);return strings[key];};
}};
vm.runInNewContext(fs.readFileSync('app/lib/visitDisplay.js','utf8'),ctx);
const display=ctx.exports;
test('native visit summary and event timeline contain display fields only',()=>{
    const visit={city:'Porto',country:'Portugal',visitorId:'private-id',userId:'private-id',
        visitIp:'private-ip',actions:0,browserName:'Example',resolution:'1024x768',deviceType:'Tablet',
        serverDatePretty:'Today',serverTimePretty:'10:00',siteCurrency:'EUR',
        customVariables:{1:{customVariableValue1:'private-variable'}},
        actionDetails:[{type:'event',eventCategory:'Play',eventAction:'Start',eventValue:0,
            url:'https://private-user@example.invalid/watch?token_auth=private-token'},
            {type:'ecommerceOrder',revenue:0,orderId:'Demo',itemDetails:[{itemName:'Cup',quantity:2,price:4}]}]};
    const row=display.row({attributes:visit},12);
    assert.equal(row.id,'12');
    assert.match(row.title,/Porto/);
    assert.match(row.time,/10:00/);
    assert.match(row.subtitle,/0/);
    const detail=display.detail(visit);
    assert.equal(detail.actions.length,3);
    assert.match(detail.actions[0].value,/Start/);
    assert.match(detail.actions[1].value,/0 EUR/);
    assert.match(detail.actions[2].title,/Cup/);
    assert.doesNotMatch(JSON.stringify([row,detail]),/private-|token_auth/);
});
test('live counters distinguish zero from missing data',()=>{
    const counters=display.counters({visits:0,actions:0},null);
    assert.match(counters[0].title,/30/);
    assert.match(counters[0].value,/0/);
    assert.match(counters[1].title,/24/);
    assert.match(counters[1].value,/—/);
    assert.doesNotMatch(counters[1].value,/0/);
});

test('visit identifiers and custom variables are opt-in and links are attached to their own rows',()=>{
    const v={visitIp:'192.0.2.1',userId:'demo-id',referrerUrl:'https://example.invalid/start',
        customVariables:{1:{customVariableName1:'Count',customVariableValue1:0},
                         2:{customVariableName2:'token',customVariableValue2:'omit-me'}},
        actionDetails:[{type:'outlink',url:'https://example.invalid/more'}]};
    const detail=display.detail(v,(field,url)=>{field.host='example.invalid';field.link=url.split('/').pop();});
    assert.doesNotMatch(JSON.stringify(detail),/192\.0|demo-id|omit-me/);
    assert.equal(detail.fields.find(f=>f.host).link,'start');
    assert.equal(detail.actions[0].link,'more');
    const privateFields=display.privateFields(v);
    assert.deepEqual(Array.from(privateFields,f=>f.value),['192.0.2.1','demo-id','0']);
});
