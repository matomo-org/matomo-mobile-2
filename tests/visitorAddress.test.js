const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const controller = fs.readFileSync('app/controllers/visitor.js', 'utf8');
const widget = fs.readFileSync('app/widgets/org.piwik.tableviewrow/controllers/title_value.js', 'utf8');
function render(ip) {
    const rows = [];
    const start = controller.indexOf('if (visitor.visitIp)');
    const end = controller.indexOf('if (visitor.visitorType)', start);
    assert.ok(start >= 0 && end > start);
    vm.runInNewContext(controller.slice(start, end), {
        visitor: {visitIp: ip}, rows, L: key => key, createRow: args => args
    });
    if (!rows.length) return null;
    const $ = {title: {}, value: {}};
    vm.runInNewContext(widget, {arguments: rows, $, exports: {}});
    return $;
}
const ip = '2001:0db8:1111:2222:3333:4444:5555:6666';
const row = render(ip);
assert.equal(row.value.text, ip);
assert.equal(row.value.wordWrap, true);
assert.equal(row.value.ellipsize, false);
assert.ok(parseInt(row.title.width) + parseInt(row.value.width) < 90);
assert.equal(render('192.0.2.1').value.width, undefined);
assert.equal(render(null), null);
console.log('Visitor address layout checks passed');
