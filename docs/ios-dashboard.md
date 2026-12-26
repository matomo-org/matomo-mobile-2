# iPhone dashboard and widgets

## Requirements

Use macOS with Xcode, the iOS SDK and command-line tools. The reference toolchain uses Node.js 24, Titanium CLI 9.2.0, Alloy 3.1.0 and Titanium SDK 13.4.1.GA. A Java runtime on PATH is required by the icon generator. Use Xcode 26 or later for the Liquid Glass APIs. The dashboard and widget extension require iOS 17 or later. The host retains its existing entry point for iPad and older iPhones. On iOS 26 the dashboard uses native tabs, interactive glass controls and system sheets. Earlier supported systems use standard materials.

Start in a fresh checkout with no generated Resources or build directory. The commands below install the CLI and Alloy outside the checkout. If you already have these tools on PATH and the pinned SDK installed, skip setup.

```sh
tools_dir="$(mktemp -d)"
npm install --prefix "$tools_dir" titanium@9.2.0 alloy@3.1.0
export PATH="$tools_dir/node_modules/.bin:$PATH"
ti sdk install 13.4.1.GA
ti sdk list
```

## Build and check

Run these commands at the root of the checkout. The simulator build does not require a device, an analytics account or a distribution certificate.

```sh
node tests/mobilePreferences.test.js
node tests/liveRefresh.test.js
node tests/visitorAddress.test.js
node tests/ios/menuAccessibility.js
node tests/ios/dashboard.js
node tests/ios/reports.js
node tests/ios/widgets.js
ti build -p ios -T simulator --build-only --no-prompt
node tests/ios/verify-build.js
```

The offline tests use synthetic inputs and in-memory substitutes for Titanium networking and storage. They exercise cancellation, site and period changes, handling of missing totals, partial device samples, account removal and the legacy report route. The last command checks the generated bridge, dashboard, packaged JavaScript, embedded extension and App Intents metadata. A green Xcode build alone does not prove that Titanium ran the native hook.

The project hook in `hooks/matomo-dashboard.js` runs immediately before Xcode builds the generated project. It adds a handler to the generated AppModule and includes SwiftUI in an existing Swift compilation unit. It does not edit the installed SDK. Check the generated file names and event method signature when upgrading Titanium. Rebuild from a clean checkout after SDK changes.

## Signing and data flow

The checked-in identifiers follow the upstream application ID. A signed device build requires an explicit app ID, a child extension ID and one App Group authorized for both targets. A contributor using different identifiers must update the app ID in `tiapp.xml`, the extension bundle ID in its Xcode project, and the matching App Group in `tiapp.xml`, the extension entitlements, `app/lib/iosWidgets.js` and `Widgets.swift`. Use signing assets managed by your development team. Do not check in certificates, provisioning profiles or account settings.

After site selection, Alloy retains the account and authenticated requests. Only the report view model crosses into SwiftUI. Dashboard and widget queries use HTTPS and send authentication in the POST body. The app writes site summaries to the shared container. The extension has no network client. Summaries include local account and site keys, site names, counts, timestamps, city, country and referral labels. They exclude authentication fields, raw visits, visitor IDs and IP addresses. Removing an account invalidates pending responses and clears its shared summaries. WidgetKit can retain an earlier rendering until the next timeline update.

Open a site in the app before configuring a widget. Each widget has its own site selection. Last Visits also stores a period per instance. Sites opened in the current session refresh approximately once per minute while the app is in the foreground. WidgetKit controls display refresh. An expired entry shows a timestamped snapshot in place of live details. The widget does not make authenticated requests in the background.

## Dashboard preferences

**Reports** loads the selected site’s classic categories and dashboard widgets through `piwikReports`. Search by category or report title, expand a category, or open its overview. Individual reports use the classic session date and segment. The dashboard period controls the channel summary. If metadata is empty or unavailable, retry or use Classic reports. Pull to refresh requests both the catalog and summary through their existing adapters.

On iPhone, open **More** to choose the start screen and Live refresh interval. The choices are local to the device and shared across sites. Home is the default. Live and Reports select the corresponding native tab. Visitor log opens the existing Alloy controller once after site selection, using the current account, site, segment and classic report date. Returning opens Home. You can also open Visitor log directly from More. Changing the preference takes effect the next time the dashboard opens.

Live defaults to 60 seconds. Choose 5, 10, 15, 30, 45, 60, 90 or 120 seconds. The classic Live report keeps its 45-second default until an interval is saved. The initial dashboard load includes historical reports. Each automatic poll requests just the five-minute counters and recent visit details in one bulk request. The next interval starts after completion, including after a failed poll. Slow connections increase the time between updates. Live and historical timestamps are independent. Leaving Live stops polling. Losing focus, backgrounding or closing cancels dashboard requests and clears the polling timer. Widget summaries have their own foreground refresh schedule.

## Manual checks and limitations

- With VoiceOver, verify the anchored site, period and options menus. Filter sites with Search sites and select a match from Results. Check System, Light and Dark in Appearance. Change the interval and start screen, restart and verify each start screen. Return from Visitor log and change the date once. Verify the closed log does not refresh. Check site and period labels, daily visitor values, channel names and counts, and the Close button and escape gesture on sheets. Verify that both classic sidebars can be dismissed.
- Select five seconds and monitor request counts on a test server without capturing request bodies. Check one live poll at a time, retry after failure, no historical queries from the timer and no polling after leaving Live or putting the app in the background. Resume twice and check that the interval does not accelerate. Offline tests cover scheduling and generated labels. VoiceOver behavior and interactive navigation require a running app.

- Sign in to a test server using the existing login method. Verify two-factor authentication where enabled, network failures, site selection and switching accounts. Confirm that classic reports remain accessible.
- Compare unique visitors with the same Matomo site and period. Daily unique counts are never added together to estimate the period total. Today and yesterday show the seven days ending on the selected day. Chart labels use the device calendar, which may differ from the site's timezone.
- Confirm that device counts represent visits. Partial breakdowns should be unavailable. The base map is geographic context. The current adapter supplies city and country names but no coordinates, so the city list works without placing inferred pins.
- Add two instances for different sites. Check zero, missing and expired data, a constant series, long names, the Lock Screen, VoiceOver, larger text, Reduce Transparency and light and dark appearance. Check account removal on a test device.
- Existing login fields, hints, token instructions and navigation labels use the app's translation mechanism. The glass login button inherits the existing button title. New dashboard and widget copy currently defaults to English. The native views do not yet track all in-app language changes; numbers and dates follow system formatting. Test additional translations before release.

## Attribution

The changes follow the repository's [license and Mobile Device Exception](../LICENSE) and [legal notice](../LEGALNOTICE). The dotted map is derived from the [Natural Earth 1:110m land polygons](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/), published under [Natural Earth's public domain terms](https://www.naturalearthdata.com/about/terms-of-use/). The native UI uses system fonts and SF Symbols through Apple's frameworks. It does not redistribute font or icon files.
