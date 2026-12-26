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

    var win = Ti.UI.createWindow({
        modal: true, modalStyle: Ti.UI.iOS.MODAL_PRESENTATION_FULLSCREEN,
        extendSafeArea: false, backgroundColor: '#F3F6FA', layout: 'vertical'
    });
    var header = Ti.UI.createView({height: Ti.UI.SIZE, backgroundColor: '#FFFFFF'});
    header.add(Ti.UI.createLabel({
        text: title, left: 16, right: '35%', top: 16, bottom: 16,
        height: Ti.UI.SIZE, color: '#10182F', font: {fontSize: 18, fontWeight: 'bold'}
    }));
    var cancel = Ti.UI.createButton({title: cancelTitle, right: 12, color: '#007D82'});
    cancel.addEventListener('click', function () { finish(-1); });
    header.add(cancel);
    win.add(header);
    win.add(table);
    function dismiss() { win.close(); }
    win.addEventListener('open', function () {
        if (selected > 0) {
            table.scrollToIndex(selected, {animated: false});
        }
    });
    win.open();
};
