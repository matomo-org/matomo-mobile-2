// Matomo Mobile • GPL-3.0-or-later
var Alloy = require('alloy');
var L = require('L');
var active = null;

exports.open = function (session, callback) {
    var account = session.getAccount(), site = session.getWebsite();
    if (!account || !site || typeof callback !== 'function' || account.get('active') === false) return false;
    var siteId = site.getSiteId();
    if (active && active.current()) return false;
    if (active) active.cancel();

    var ui = Ti.UI, ios = Ti.Platform.osname !== 'android';
    var title = L('Mobile_ChooseSegment');
    var options = {backgroundColor: '#ffffff', title: title, navBarHidden: true};
    if (ios) {
        options.modal = true;
        options.modalStyle = ui.iOS.MODAL_PRESENTATION_FULLSCREEN;
    }
    var win = ui.createWindow(options);
    var content = ui.createView({layout: 'vertical', top: 0, bottom: 0, left: 0, right: 0});
    var heading = ui.createLabel({text: title, color: '#142c43', height: ui.SIZE,
        top: 12, bottom: 8, font: {fontSize: 20, fontWeight: 'bold'}});
    var search = ui.createSearchBar({width: ui.FILL, height: 52, accessibilityLabel: title});
    var selected = session.getSegment();
    var unfiltered = !selected || String(selected.getIdSegment()) === '-1';
    var all = ui.createButton({title: (unfiltered ? '✓ ' : '') + L('SegmentEditor_DefaultAllVisits'),
        width: ui.FILL, height: 50});
    var status = ui.createLabel({width: ui.FILL, height: ui.SIZE, color: '#41566c', textAlign: 'center'});
    var retry = ui.createButton({title: L('General_Refresh'), width: ui.FILL});
    var cancelButton = ui.createButton({title: L('General_Cancel'), width: ui.FILL, height: 50});
    var list = ui.createTableView({width: ui.FILL, height: ui.FILL, backgroundColor: '#ffffff'});
    var request = null, closed = false, models = [], query = '', phase = 'loading', revision = 0;
    var owner = {current: current, cancel: cancel};

    function current() {
        return !closed && active === owner && account === session.getAccount() &&
            site === session.getWebsite() && site.getSiteId() === siteId &&
            account.get('active') !== false && selected === session.getSegment();
    }

    function setRows(rows) {
        if (ios) list.data = rows;
        else list.setData(rows);
    }

    function detach() {
        if (closed) return;
        closed = true;
        if (active === owner) active = null;
        session.off('accountChanged', cancel);
        session.off('websiteChanged', cancel);
        session.off('segmentChanged', cancel);
        account.off('change:active', check);
        var old = request;
        request = null;
        if (old) {
            old.off('reset', success);
            old.off('error', failure);
            old.abortRunningRequests();
        }
        models = [];
        setRows([]);
    }

    function cancel() {
        if (closed) return;
        detach();
        win.close();
    }

    function check() {
        if (current()) return true;
        cancel();
        return false;
    }

    function choose(model) {
        if (!check()) return;
        cancel();
        callback({segment: model});
    }

    function render() {
        var rows = [];
        revision++;
        models.forEach(function (model, index) {
            var name = String(model.getName() || '');
            if (name.toLocaleLowerCase().indexOf(query) < 0) return;
            var checked = selected && String(selected.getIdSegment()) === String(model.getIdSegment());
            // Keep models and segment definitions out of native row properties.
            rows.push(ui.createTableViewRow({title: (checked ? '✓ ' : '') + name,
                height: 52, color: '#142c43', backgroundColor: '#ffffff',
                segmentIndex: index, segmentRevision: revision}));
        });
        setRows(rows);
        status.text = phase === 'loading' ? L('General_LoadingData') :
            phase === 'error' ? L('Mobile_NetworkError') : rows.length ? '' : L('Mobile_NoDataShort');
        status.height = status.text ? ui.SIZE : 0;
        retry.visible = phase === 'error';
        retry.height = retry.visible ? 50 : 0;
    }

    var success, failure;
    function load() {
        if (!check() || request) return;
        phase = 'loading';
        models = [];
        render();
        var collection = Alloy.createCollection('piwikSegments');
        request = collection;
        function finish(ok) {
            if (request !== collection || !check()) return;
            request = null;
            collection.off('reset', success);
            collection.off('error', failure);
            phase = ok ? 'ready' : 'error';
            if (ok) collection.forEach(function (model) { models.push(model); });
            render();
        }
        success = function () { finish(true); };
        failure = function () { finish(false); };
        collection.on('reset', success);
        collection.on('error', failure);
        try {
            collection.fetchSegments({account: account, params: {
                idSite: siteId, showColumns: 'idsegment,name,definition', filter_limit: -1
            }});
        } catch (_) { failure(); }
    }

    [heading, cancelButton, search, all, status, retry, list].forEach(function (view) { content.add(view); });
    win.add(content);
    search.addEventListener('change', function (event) {
        if (!check()) return;
        query = String(event.value || '').trim().toLocaleLowerCase();
        render();
    });
    search.addEventListener('return', function () { search.blur(); });
    list.addEventListener('click', function (event) {
        var row = event.row;
        if (row && row.segmentRevision === revision && models[row.segmentIndex]) choose(models[row.segmentIndex]);
    });
    all.addEventListener('click', function () { choose(null); });
    retry.addEventListener('click', function () { if (phase === 'error') load(); });
    cancelButton.addEventListener('click', cancel);
    win.addEventListener('close', detach);
    win.addEventListener('open', load);
    win.addEventListener('focus', check);
    var lastInsets = '';
    win.addEventListener('postlayout', function () {
        var padding = win.safeAreaPadding;
        if (closed || !padding) return;
        var key = [padding.top, padding.bottom, padding.left, padding.right].join(',');
        if (lastInsets === key) return;
        lastInsets = key;
        content.applyProperties(padding);
    });
    if (!ios) win.addEventListener('androidback', cancel);
    active = owner;
    session.on('accountChanged', cancel);
    session.on('websiteChanged', cancel);
    session.on('segmentChanged', cancel);
    account.on('change:active', check);
    try { win.open(); } catch (error) { detach(); throw error; }
    return true;
};
