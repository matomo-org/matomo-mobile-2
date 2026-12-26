# Android dashboard and home screen widgets

This change targets Matomo Mobile 2.7.0 on Android, based on revision
`913862ef6b2216ca5d6e350f80756d64fff71861`. The application ID remains
`org.piwik.mobile2`. Use a clean checkout and a disposable emulator for manual
testing. A debug APK can conflict with a production installation.

## Build without installing

The reference environment uses Node.js 24.22.2, Titanium CLI 9.2.0, Alloy
3.1.0, Titanium SDK 13.4.1.GA, JDK 25.0.4 and Android SDK platform 36 with
Build Tools 36.0.0 and platform-tools. The minimum Android API is 33.
Configure JAVA_HOME and ANDROID_HOME and make the Android command-line tools
available on PATH. Use an Android SDK with the required licenses already
accepted. The first Gradle run needs access to dependency repositories.

Run these commands from the repository root in a POSIX shell. Keep the CLI
installation outside the checkout. Skip the SDK installation if already listed.

```sh
tools_dir=$(mktemp -d)
npm install --prefix "$tools_dir" titanium@9.2.0 alloy@3.1.0
export PATH="$tools_dir/node_modules/.bin:$PATH"
ti sdk list
ti sdk install 13.4.1.GA
ti info -t android
ti build -p android -T device -b --no-prompt --no-colors
```

If using a dedicated Titanium configuration, insert
`--config-file "$CONFIG_FILE"` immediately after `ti` in each command.
The build-only flag skips installation. The generated Gradle project produces
`build/android/app/build/outputs/apk/debug/app-debug.apk`. Use the SDK's
`apksigner verify` and `aapt2 dump badging` with that path to check signing,
package and version. Debug keys and build timestamps vary between environments.
Do not distribute the debug build or add generated files to source control.

## Automated tests

```sh
node --test tests/*.test.js
```

The tests use synthetic inputs and need no account or network. They cover
report parsing, cancellation, site changes, legacy navigation, independent
widget instances, incomplete samples, stale history and logout. They exercise
the JavaScript bridge with simulated events. Native rendering needs a separate
manual check.

## Manual checks

1. On a disposable API 33+ emulator, use an authorized test server and test
   account. Verify the login screen in two languages, including a language
   with long labels. Check both themes and larger text sizes.
2. Choose a site. Compare visitors, visits and page views with Matomo for
   today, yesterday, 7 days and 30 days. Today and yesterday use a seven-day
   trend ending on the selected date. Missing values should remain unavailable.
3. Switch sites during a request. Check that late results cannot overwrite the
   selected site. Open Live, channels and the legacy reports, then return.
   Check offline recovery. The world map cannot place visits without coordinates.
4. Visit two sites in the app. Add Live and Last Visits from the launcher.
   Tap each site label to configure it. Change the date range for Last Visits.
   Resize independently, including narrow tall and wide layouts around
   175 × 256 dp and 373 × 256 dp. Verify clipping, empty states, five-minute
   counts and partial device breakdowns.
5. Background the app, wait for stale data and resume. Remove the test account
   and verify cached reports disappear. Never use personal data in screenshots.

## Dashboard preferences and accessibility

Open **Mais** (More) and choose **Atualização ao vivo** to set the delay to
5, 10, 15, 30, 45, 60, 90 or 120 seconds. The dashboard default is 60 seconds.
The delay starts when a request completes. Only the focused Live tab polls.
Each automatic request uses `mobileReports.fetchLive` for the five-minute
counters and recent visits. Historical totals and their timestamps stay
unchanged. Opening a native dialog suspends polling. Backgrounding the app cancels
the outstanding request. Returning to an overdue Live tab schedules one
refresh without replaying missed intervals. Widget refresh is independent.

**Tela inicial** chooses the initial destination after site selection on this
device. Options are overview (default), Live, Reports and the classic
visitor log. The log requires the current account and site to match the active
session. It uses the classic report date and segment. Back returns to overview
without reopening the log. **Mais** also offers direct access to the log.
Preferences contain no account credentials or report data.

For manual regression testing on an authorized test instance:

1. Choose each start screen and reopen the app. Check that visitor log startup
   skips the dashboard request. Verify Back and the separate log shortcut.
2. Choose five seconds and use request counts on a test server to check for
   overlapping requests under slow responses. Open a native dialog, switch tabs,
   background and resume twice. Check that polling stops and resumes once.
   Avoid recording request bodies or authentication details.
3. With TalkBack, check tab labels, selected options, chart dates and values.
   Move between days with the accessibility scroll actions or arrow keys.
   Verify the channel summary against the list. Increase the font size and
   close a scrolled dialog using the persistent **Fechar** button and Back.

## Data flow and limitations

Alloy owns the session. The dashboard receives display data through a
non-exported receiver. The widgets show locally cached summaries, including
site names and visit details, visible to anyone who can view the home screen.
Only add widgets where this is appropriate. Widget receivers do not store
credentials or make authenticated requests. While active, the app refreshes
widget reports every minute. Background redraws cannot fetch fresh data.

The login uses the existing Matomo translations and its original button label.
The new native dashboard and widgets have predominantly Brazilian Portuguese
labels, some English labels and locale-specific formatting. They do not yet
follow all Matomo language choices. Extract the native strings and plural forms
and connect date and number formatting to the selected language before a
fully localized release.

The site, period, refresh interval, start screen and appearance selectors
use native Android single-choice dialogs. Check the selected row, cancellation
with Back and the full site browser when the quick list is empty.

## Report catalog

Open **Relatórios → Todos os relatórios** to search by category or report
name. The catalog loads independently of the channel summary using
piwikReports.fetchAllReports for the current account and site, including
resolved dashboard widgets. As in the classic chooser, API and MultiSites
are excluded. Android receives only labels. Categories open composite views.
Individual reports use the original Alloy models, session date and segment.
The period above the channel chart applies to the summary.

For manual verification, try a plugin report, a dashboard category and both
detail types. Switch sites during loading and check that previous results
never appear. Verify retry after an empty response, failure or 30-second
timeout. Live visitors and the visitor log remain accessible from Reports.

## Licensing

The [project license](../LICENSE) applies, including the existing exception.
See also [LEGALNOTICE](../LEGALNOTICE). Vector resources are adapted from
[Lucide](https://lucide.dev/) under ISC, including Feather-derived icons
under MIT. The point map is derived from [Natural Earth](https://www.naturalearthdata.com/),
which is public domain. Keep the [bundled attribution and license texts](../app/platform/android/res/raw/mr_licenses.txt)
with redistributed assets.
