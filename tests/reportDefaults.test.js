// GPL-3.0-or-later
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync('app/' + name + '.js', 'utf8');
const Alloy = {CFG:{account:{defaultReportDate:'yesterday'},settings:{}},
    createCollection: () => ({settings: () => settings})};
const modules = {alloy:Alloy, session:{setReportDate: d => updates.push([d.getPeriod(), d.getDate()])}};
function run(code) {
    const context = {exports:{}, module:{}, Alloy, require: name => modules[name],
        _:{extend:Object.assign, isArray:Array.isArray}, console:{warn(){}}};
    vm.runInNewContext(code, context);
    return context.module.exports || context.exports.definition;
}
const DateModel = modules['report/date'] = run(read('lib/report/date'));
const preferences = run(read('models/piwikAccountPreferences'));
const api = new (preferences.extendCollection(function Collection() {}))();
api.config = preferences.config;
function fromServer(value) {
    let result;
    api.fetch = options => options.success(null, [null,value]);
    api.fetchPreferences({get:()=>null}, (_, report, date) => { result = date; });
    return result;
}
for (const value of [null, undefined, '', {}, {result:'error'}, {value:null}, 'constructor', 'unknown']) {
    assert.equal(fromServer(value), 'yesterday');
}
for (const value of ['today','yesterday','week','month','year','last7','last30','previous7','previous30']) {
    assert.equal(fromServer(value), value);
    assert.equal(fromServer({value}), value);
}
const settings = new (run(read('models/appSettings')).extendModel(function Model() {}))();
const values = {reportDate:'invalid',reportPeriod:'day'};
const updates = [];
let changed, listener;
settings.get = key => values[key];
settings.hasChanged = key => changed.includes(key);
settings.on = (event, callback) => { assert.equal(event,'change'); listener = callback; };
settings.set = attrs => {
    changed = Object.keys(attrs).filter(k => values[k] !== attrs[k]);
    Object.assign(values,attrs);
    if (changed.length) listener();
};
const index = read('controllers/index');
const start = index.indexOf('function updateReportDate()');
const init = index.slice(start).split('(function () {')[0];
const bind = index.slice(index.indexOf("    settings.on('change'",start)).split('    });')[0];
run(init + '\nvar settings = Alloy.createCollection("AppSettings").settings();\n' + bind + '    });\nupdateReportDate();');
assert.equal(settings.hasReportDate(),false);
settings.setReportDateAndPeriod('week','today');
settings.setReportDateAndPeriod('month','today');
settings.setReportDateAndPeriod('month','today');
settings.set({language:'en'});
settings.setReportDateAndPeriod('range','last7');
assert.equal(settings.hasReportDate(),true);
assert.deepEqual(updates,[['day','yesterday'],['week','today'],['month','today'],['range','last7']]);
