// GPL-3.0-or-later. Keep filter models on the Alloy side of the bridge.
exports.open = function (session, action) {
    var account = session.getAccount(), site = session.getWebsite();
    if (!account || !site) return false;

    function current() {
        return session.getAccount() === account && session.getWebsite() === site &&
            account.get('active') !== false;
    }

    if (action === 'detailDate') {
        var selected = session.getReportDate();
        if (!current()) return false;
        return require('nativeReportDate').open({
            period: selected ? selected.getPeriodQueryString() : 'day',
            date: selected ? selected.getDateQueryString() : 'today'
        }, function (period, date) {
            if (!current() || session.getReportDate() !== selected || !date ||
                ['day','week','month','year','range'].indexOf(period) < 0) return;
            var next = new (require('report/date'))();
            next.setPeriod(period);
            next.setDate(date);
            session.setReportDate(next);
        }, session);
    }
    if (action === 'detailSegment') {
        return require('nativeReportSegment').open(session, function (event) {
            if (!current() || !event || !Object.prototype.hasOwnProperty.call(event, 'segment')) return;
            // resetSegment alone does not notify open reports.
            session.setSegment(event.segment || null);
        });
    }
    return false;
};
