// Matomo Mobile • GPL-3.0-or-later
var ReportDate = require('report/date');
var L = require('L');
var active = null;

// Use local calendar days throughout. UTC serialization shifts dates in some zones.
function day(value) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function format(value) {
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return value.getFullYear() + '-' + pad(value.getMonth() + 1) + '-' + pad(value.getDate());
}

exports.open = function (params, choose, session) {
    if (active) return false;
    var account = session.getAccount(), site = session.getWebsite();
    var siteId = site.getSiteId();
    var layout = require('layout');
    var ui = Ti.UI;
    var android = Ti.Platform.osname === 'android';
    function dp(n) { return android ? n + 'dp' : n; }
    var model = new ReportDate();
    var periods = model.getAvailablePeriods(), ranges = model.getAvailableDateRanges();
    var period = params.period, preset = params.date;
    var min = new Date(2008, 0, 1), max = day(new Date());
    var dates, dialog, closed = false;
    var events = ['accountChanged', 'websiteChanged', 'reportDateChanged'];
    var root = android ? ui.createView({width: ui.FILL, height: ui.FILL}) :
        ui.createWindow({title: L('General_ChooseDate'), navBarHidden: false});
    root.backgroundColor = '#F3F6FA';

    function detach() {
        if (closed) return;
        closed = true;
        active = dialog = null;
        account.off('change:active', cancel);
        events.forEach(function (event) { session.off(event, cancel); });
    }

    function finish(apply) {
        if (closed) return;
        detach();
        try {
            if (apply && site === session.getWebsite() && site.getSiteId() === siteId &&
                account === session.getAccount() && account.get('active') !== false) {
                var from = dates[0], to = dates[1];
                var custom = period === 'range' ?
                    format(from < to ? from : to) + ',' + format(from < to ? to : from) : format(from);
                choose(period, preset || custom);
            }
        } finally {
            layout.close(root);
        }
    }

    function cancel() { finish(false); }

    function initialDates() {
        model.setPeriod(period);
        model.setDate(preset);
        // Preserve the selected anchor for weeks, including historical Sundays.
        var pair = period === 'range' ? model.getRangeDate() : [model.toDate(preset), max];
        return pair.map(function (value) {
            var d = day(value);
            if (d < min) return min;
            return d <= max ? d : max;
        });
    }

    dates = initialDates();
    if (!ReportDate.isPreset(period, preset)) preset = null;

    function button(title, click) {
        var control = ui.createButton({title: title, accessibilityLabel: title,
            height: dp(48), width: ui.FILL, color: '#174990', backgroundColor: '#FFFFFF',
            borderRadius: dp(10), top: dp(4), font: {fontSize: android ? '15sp' : 15}});
        control.addEventListener('click', function () { if (!closed && !dialog) click(); });
        return control;
    }

    var scroll = ui.createScrollView({layout: 'vertical', contentHeight: 'auto',
        contentWidth: '100%', left: dp(16), right: dp(16), top: android ? dp(64) : 0, bottom: 0});
    if (android) {
        var cancelButton = button(L('General_Cancel'), cancel);
        var done = button(L('General_Done'), function () { finish(true); });
        var bar = ui.createView({top: 0, height: '60dp', left: '16dp', right: '16dp'});
        cancelButton.width = done.width = '48%';
        cancelButton.left = done.right = 0;
        bar.add(cancelButton);
        bar.add(done);
        root.add(bar);
    } else {
        root.leftNavButton = ui.createButton({title: L('General_Cancel')});
        root.rightNavButton = ui.createButton({title: L('General_Done')});
        root.leftNavButton.addEventListener('click', cancel);
        root.rightNavButton.addEventListener('click', function () { finish(true); });
    }
    root.add(scroll);

    function heading(text) {
        return ui.createLabel({text: text, color: '#10182F', left: 0, top: dp(16),
            height: ui.SIZE, font: {fontSize: android ? '17sp' : 17, fontWeight: 'bold'}});
    }

    function mark(control, title, selected) {
        control.title = (selected ? '✓ ' : '') + title;
        control.accessibilityLabel = control.title;
        control.backgroundColor = selected ? '#174990' : '#FFFFFF';
        control.color = selected ? '#FFFFFF' : '#174990';
    }

    scroll.add(heading(L('General_Period')));
    var choices = Object.keys(periods).map(function (key) {
        var control = button(periods[key], function () {
            period = key;
            preset = null;
            update();
        });
        scroll.add(control);
        return {key: key, control: control};
    });

    function edit(index, value) {
        if (closed || !value || typeof value.getTime !== 'function' || !isFinite(value.getTime())) return;
        var next = day(value);
        if (next < min || next > max || +next === +dates[index]) return;
        dates[index] = next;
        preset = null;
        update();
    }

    var fields = [0, 1].map(function (index) {
        var box = ui.createView({layout: 'vertical', height: ui.SIZE, width: ui.FILL});
        var label = heading('');
        box.add(label);
        var control;
        if (android) {
            control = button('', function () {
                var picker = ui.createPicker({type: ui.PICKER_TYPE_DATE, minDate: min, maxDate: max});
                dialog = picker;
                picker.showDatePickerDialog({
                    title: label.text, value: dates[index], minDate: min, maxDate: max,
                    callback: function (event) {
                        if (closed || dialog !== picker) return;
                        dialog = null;
                        if (event && !event.cancel) edit(index, event.value);
                    }
                });
            });
        } else {
            control = ui.createPicker({type: ui.PICKER_TYPE_DATE, datePickerStyle: ui.DATE_PICKER_STYLE_INLINE,
                backgroundColor: ui.userInterfaceStyle === ui.USER_INTERFACE_STYLE_DARK ? '#15171C' : '#FFFFFF',
                minDate: min, maxDate: max, value: dates[index], width: ui.FILL, height: 360});
            control.addEventListener('change', function (event) { edit(index, event.value); });
        }
        box.add(control);
        scroll.add(box);
        return {box: box, label: label, control: control};
    });

    scroll.add(heading(L('General_ChooseDate')));
    var shortcuts = ranges.map(function (range) {
        var control = button(range.label, function () {
            period = range.period;
            preset = range.date;
            dates = initialDates();
            update();
        });
        scroll.add(control);
        return control;
    });
    scroll.add(ui.createView({height: dp(36)}));

    function update() {
        choices.forEach(function (choice) {
            mark(choice.control, periods[choice.key], period === choice.key);
        });
        ranges.forEach(function (range, index) {
            mark(shortcuts[index], range.label, period === range.period && preset === range.date);
        });
        fields.forEach(function (field, index) {
            var visible = !index || period === 'range';
            field.box.visible = visible;
            field.box.height = visible ? ui.SIZE : 0;
            var title = L(index ? 'General_DateRangeTo' :
                period === 'range' ? 'General_DateRangeFrom' : 'General_Date');
            field.label.text = title;
            if (android) {
                field.control.title = dates[index].toLocaleDateString();
                field.control.accessibilityLabel = title + ' ' + field.control.title;
            } else {
                field.control.accessibilityLabel = title;
                if (+field.control.value !== +dates[index]) field.control.value = dates[index];
            }
        });
    }

    update();
    active = root;
    root.addEventListener('close', detach);
    account.on('change:active', cancel);
    events.forEach(function (event) { session.on(event, cancel); });
    try {
        layout.open(root);
    } catch (error) {
        detach();
        return false;
    }
    return true;
};
