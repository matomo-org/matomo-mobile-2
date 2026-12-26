const fs = require('node:fs');
const assert = require('node:assert/strict');
const read = p => fs.readFileSync(p, 'utf8');
let controls = 0;
for (const file of fs.readdirSync('app/views').filter(f => f.endsWith('.xml'))) {
    const xml = read('app/views/' + file);
    for (const [,name] of xml.matchAll(/class="(reportChooserButton|reportConfiguratorButton)"/g)) {
        const style = read('app/styles/' + file.replace('.xml', '.tss'));
        const key = name === 'reportChooserButton' ? 'Mobile_ChooseReport' : 'General_Settings';
        assert.ok(style.includes('".' + name + '[platform=ios]": {\n    accessibilityLabel: L(\'' + key + '\')'), file);
        controls++;
    }
}
assert.ok(controls >= 12);
for (const [name,side] of [['report_chooser','Left'],['report_configurator','Right']]) {
    assert.ok(read('app/views/'+name+'.xml').includes('class="closeSidebar" formFactor="handheld" onClick="hide'+side+'Sidebar"'));
    assert.ok(read('app/controllers/'+name+'.js').includes('function hide'+side+'Sidebar'));
    assert.ok(read('app/styles/'+name+'.tss').includes("title: L('General_Close')"));
}
console.log(controls + ' classic menu labels and two dismissal controls checked');
