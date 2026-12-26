// GPL-3.0-or-later
// A native table keeps long translations scrollable, including on small screens.
exports.open = function (title, options, current, select) {
    var cancelTitle = require('L')('General_Cancel');
    var selected = current == null ? -1 : Number(current);
    var rows = options.map(function (text, index) {
        var active = index === selected;
        var row = Ti.UI.createTableViewRow({
            height: Ti.UI.SIZE,
            backgroundColor: active ? '#E6F5F5' : '#FFFFFF',
            accessibilityLabel: text,
            accessibilityValue: active ? require('L')('General_Yes') : ''
        });
        row.add(Ti.UI.createLabel({
            text: text, left: 18, right: 44, top: 14, bottom: 14,
            height: Ti.UI.SIZE, touchEnabled: false,
            color: active ? '#007D82' : '#10182F',
            font: {fontSize: 16, fontWeight: active ? 'bold' : 'normal'}
        }));
        if (active) {
            row.add(Ti.UI.createLabel({
                text: '✓', right: 16, color: '#007D82', touchEnabled: false,
                accessibilityHidden: true, font: {fontSize: 20}
            }));
        }
        return row;
    });
    var table = Ti.UI.createTableView({
        data: rows, separatorColor: '#DFE6EF', backgroundColor: '#FFFFFF',
        height: Ti.UI.FILL
    });
    var finished = false;
    function finish(index) {
        if (finished) {
            return;
        }
        finished = true;
        dismiss();
        if (index >= 0 && index < options.length && index !== selected) {
            select({index: index});
        }
    }
    table.addEventListener('click', function (event) {
        finish(event.index);
    });

    var dialog = Ti.UI.createAlertDialog({
        title: title, androidView: table, buttonNames: [cancelTitle], cancel: 0
    });
    function dismiss() { dialog.hide(); }
    dialog.addEventListener('click', function () { finished = true; });
    dialog.addEventListener('cancel', function () { finished = true; });
    dialog.show();
    if (selected > 0) {
        table.scrollToIndex(selected, {animated: false});
    }
};
