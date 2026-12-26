# Native report parity

## Scope and evidence

At the inspected revisions, both native catalogs delegate report detail to Titanium Alloy. Full native parity remains open. This inventory describes the baseline and the proposed contract. Unchecked items require verification on each platform.

| Platform | Baseline | Dashboard and routing |
| --- | --- | --- |
| Android | `4f4dbf1` | Java Android Views in `Dashboard.java`. In `app/lib/materialDashboard.js`, `openReport` routes category and report events to Alloy. Keep Live Visitors and the visitor log reachable. |
| iOS | `32c5f2f` | SwiftUI in `native/ios/Dashboard.swift`. In `app/lib/iosDashboard.js`, `openReport` resolves a destination to a category or individual report. Keep Real Time, visitor log and classic access reachable. |

## Work in progress

Both platforms use `app/lib/nativeReports.js`, dashboard routing and native action names for all nine detail events. The provider requests one extra row and offsets by the number already loaded. Check pagination against classic Show All, especially when a search matches only later pages. See the offline checks and device checklist below.

## Pagination integrity

If the next page changes from a dimension to a summary, changes the
subtable target or loses the selected column, the previous rows stay on
screen. Retry uses the same offset. Local bars disappear when a page
mixes percentages and plain numbers. The table retains formatted values.
Collapsing the list recalculates the scale for the remaining rows.

## Summary metrics and filters

Summary tiles use the metric key from the processed report. Tapping a tile
requests the selected column again. A graph-only selection changes the graph
independently. Check zero values, identical translated labels, search and
selected-state announcements. Dimension reports retain their metric picker.

On both platforms check the report and visitor log with a custom range and
a saved segment. Verify cancel, clearing a segment, retry after an offline
request and changing accounts while the chooser is visible. Verify that the
new selections apply to the graph and table together. These device checks
are still pending.

## Classic behavior to preserve

Controller names below refer to `app/controllers/*.js`. Use the site's report metadata as the inventory. Enabled plugins and report parameters can vary by site.

| Source | Behavior | Native parity risk |
| --- | --- | --- |
| `report_chooser`, `report_composite`, `report_overview*` | Group by category. The chooser skips API and MultiSites. Load visible previews on scroll, preserving model parameters. Dimension previews request `filter_truncate=3`, summaries request `filter_limit=1`. Tap through to the full report. | A preview can omit rows. Verify complete results, section order and independent failures for large categories. Open a section by ID without another request. Back shares its updated metric and loaded rows with the category. Changing filters invalidates subtables and reloads the focused section before its siblings. |
| `report_with_dimension*`, `report_row`, `report_metadata`, `report_metrics_chooser` | Show date, selected metric, sorted labels, formatted values and available logos. Toggle Show All and Show Less, returning to the expansion point. | `more` supports expansion. Show less returns to the first 40 rows locally and re-expansion uses the same metric. Known Morpheus flags and device types render locally. Browser, brand and OS rows use category symbols in place of vendor artwork. Unsupported paths keep their text. Verify on devices. |
| `report_subtable`, `app/models/piwikProcessedReport.js` | Resolve child module, action and subtable ID from metadata. Fetch with the current date, segment, metric and row limit. | Keep request parameters in JS. A duplicate label must never select the wrong child. |
| `report_without_dimension` | Display metric tiles. Selecting a tile changes the metric and refreshes the report. | Preserve all metrics, units and selected state even without child rows. |
| `report_configurator`, `report/date.js` under `app/lib` for date logic | Site, date and segment changes affect report requests. | Dashboard period shortcuts alone cannot represent every filter. Compare native filter windows with the original date and segment controls. |

## Graph interactions

In `graph.js`, tapping the image toggles the detail icon and switch controls. The icon opens `graph_detail.js`. The enlarged image requests a metric title and legend, adapts to orientation and lets the user toggle controls by tapping. `graph_switcher.js` remembers the static or evolution preference and falls back to the available image. Android hides the switcher when switching is unavailable. iOS removes the unavailable switch item and keeps a close control in detail.

Local bars compare rows for the selected metric. The native viewer loads actual Matomo ImageGraph PNGs on demand for static and evolution modes. Only the selected graph is retained in the display payload, capped at 180000 bytes before encoding. Switching graphs clears the previous image. Server metadata, session credentials and request URLs stay in Alloy. The Advanced route remains available while device checks are pending.

- [ ] Compare graphs disabled, missing, failed, static only, evolution only and both available. Keep the table usable in every case.
- [ ] Check switching inline and enlarged, saved preference on reopen, metric and filter changes, rotation, dismissal and return to the same report.
- [ ] Chart only unambiguous numeric values with comparable units. Preserve zero and negative values. Never interpret unavailable data as zero or infer dates from rank. Expose labels, metric and original values to TalkBack and VoiceOver, with a readable table independent of color.

## Shared contract and acceptance checklist

Create the provider with `require('nativeReports').create(session, publish)`. Call `open(title, modelsArray)`, route string pairs through `action(action, value)`, and use `close()` and `dispose()` for teardown. Publish dashboard `detail` as null when closed. Android uses the `detail` action with `{key, detail}`. All fields below are required while open.

```ts
type Detail = {
  title: string, busy: boolean, error: boolean, canBack: boolean,
  sections: Array<{
    id: string, title: string, date: string, metric: string,
    metrics: Array<{id: string, title: string}>,
    rows: Array<{title: string, value: string, child: string, chartValue?: number}>,
    more: boolean, expanded?: boolean, error: boolean
  }>
}
```

- [ ] Open a category and a single report as native cards. Compare titles, dates, rows and totals against classic with identical filters. Search loaded rows locally, clear the query and distinguish no matches from no data.
- [ ] Send `detailMetric` with `section.id|metric.id` and `detailMore` with `section.id`. Verify sorting, other sections, scroll position and no duplicated rows.
- [ ] Send `detailChild` with `section.id|row.child` only for a nonempty child. Test two levels, leaves and repeated labels. Use unambiguous identifiers without the separator. Verify `detailBack` when `canBack` and `detailClose` at root, including platform back gestures.
- [ ] Exercise initial loading, partial failure, total failure and `detailRetry`. Keep successful sections readable. Check large text, focus order and accessible retry controls.
- [ ] Handle `detailDate`, `detailSegment` and `detailAdvanced` in the bridge. Check apply, cancel and return. Advanced temporarily opens the matching original controller. These paths remain migration dependencies.
- [ ] Switch site or account, close, reopen and dispose during pending requests. Reject stale results. Keep credentials, authenticated image URLs, session objects and raw errors out of bridge payloads.

## Offline checks

The bundled Node test runner passed the following baseline checks with synthetic inputs.

| Platform | Files under `tests/` | Runner result |
| --- | --- | --- |
| Android | `materialDashboard.test.js`, `mobileReports.test.js`, `reportDefaults.test.js` | 9 passed |
| iOS | `ios/dashboard.js`, `ios/reports.js`, `reportDefaults.test.js` | 3 passed |

These checks cover existing JavaScript behavior. Native detail rendering, authenticated comparisons, filter synchronization, graph gestures and device accessibility remain unverified. No build, installation or network access was used.

### Native graph checks

Run `node --test tests/reportGraph.test.js tests/nativeReports.test.js tests/reportPipeline.test.js`.
The offline tests use a simulated image transport. They exercise mode selection,
single-mode fallback, disabled graphs, preserving the server date range, segment
and metric, stale callbacks, invalid responses and cancellation. They do not
verify an authenticated server response or visual rendering. On a test device,
compare the graph with the same metric and period in Matomo, then expand, zoom,
rotate, switch modes and return to the table. Check the account switch during
loading and confirm no previous image survives.

## Native visitor log and live visitors

The dashboard and visitor-log startup route use the native visitor list.
The Live screen shows rolling 30-minute and 24-hour counters separately
from the filtered visit list. Search operates on the loaded page.
Opening a visit stops automatic refresh while the timeline is being read.
Private visit fields are hidden until explicitly revealed. Backgrounding the app
hides the fields again. Browser links require confirmation and use HTTP(S)
destinations without query strings or fragments. The native view receives a
host and temporary handle for each link. No visitor identifiers are needed for selection.

Run `node --test tests/nativeVisits.test.js tests/visitDisplay.test.js`.
On a device with an authorized account compare the first page, Older and
Newer, an empty date range, zero counters and a segment with the web report.
Check rapid site switching, pause and resume, offline retry, large text and
screen-reader navigation through a visit with events and ecommerce items.
Device-level parity is pending.
