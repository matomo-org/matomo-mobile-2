import AppIntents
import SwiftUI
import WidgetKit
import Charts

struct Point: Decodable {
    let time, value: Int

    static func domain(_ points: [Point]) -> ClosedRange<Double>? {
        guard let first = points.first, let last = points.last, first.time < last.time else { return nil }
        let values = points.map { Double($0.value) }
        let low = values.min() ?? 0
        let high = values.max() ?? 0
        // Pad only the scale. A flat series, including zero, stays centered.
        let margin = max(0.5, (high - low) * 0.08)
        return (low - margin)...(high + margin)
    }
}
struct Place: Decodable {
    let city, country: String
    let phone, desktop, tablet, total: Int
}
struct Visit: Decodable {
    let city, country, source: String
    let time: Int?
}
struct Report: Decodable { let total: Int?; let rows: [Visit] }
struct Stats: Decodable {
    let name: String
    let time: Int
    let visitors: Int?
    let places: [Place]
    let cityCount: Int
    let points: [Point]
    let reports: [String: Report]
    var updated: Date { Date(timeIntervalSince1970: Double(time)) }

    static func load() -> [String: Stats] {
        guard let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.org.piwik.mobile2.widgets"),
              let data = try? Data(contentsOf: root.appendingPathComponent("widgets.json")),
              let sites = try? JSONDecoder().decode([String: Stats].self, from: data) else { return [:] }
        return sites
    }
}

struct Site: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Site"
    static var defaultQuery = Sites()
    let id: String
    let name: String
    var displayRepresentation: DisplayRepresentation { .init(title: "\(name)") }
}
struct Sites: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [Site] {
        let data = Stats.load()
        return identifiers.compactMap { id in data[id].map { Site(id: id, name: $0.name) } }
    }
    func suggestedEntities() async throws -> [Site] {
        Stats.load().map { Site(id: $0.key, name: $0.value.name) }.sorted { $0.name < $1.name }
    }
}

enum Period: String, AppEnum {
    case today, yesterday, last7, last30
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Period"
    static var caseDisplayRepresentations: [Period: DisplayRepresentation] = [
        .today: "Today", .yesterday: "Yesterday", .last7: "Last 7 days", .last30: "Last 30 days"
    ]
    var label: String {
        switch self {
        case .today: "Today"
        case .yesterday: "Yesterday"
        case .last7: "Last 7 days"
        case .last30: "Last 30 days"
        }
    }
}
protocol Selection: WidgetConfigurationIntent {
    var site: Site? { get }
    var filter: Period? { get }
}
struct LiveChoice: Selection {
    static var title: LocalizedStringResource = "Live"
    @Parameter(title: "Site") var site: Site?
    var filter: Period? { nil }
}
struct VisitsChoice: Selection {
    static var title: LocalizedStringResource = "Last Visits"
    @Parameter(title: "Site") var site: Site?
    @Parameter(title: "Period", default: .today) var period: Period
    var filter: Period? { period }
}

struct Entry: TimelineEntry {
    let date: Date
    let stats: Stats?
    let period: Period?
    var live: Bool { period == nil }
    var fresh: Bool {
        guard let stats else { return false }
        let age = date.timeIntervalSince(stats.updated)
        return age >= 0 && age < (live ? 300 : 3600)
    }
}
struct Provider<C: Selection>: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> Entry {
        Entry(date: .now, stats: nil, period: C.self == LiveChoice.self ? nil : .today)
    }
    func snapshot(for configuration: C, in context: Context) async -> Entry {
        Entry(date: .now, stats: configuration.site.flatMap { Stats.load()[$0.id] }, period: configuration.filter)
    }
    func timeline(for configuration: C, in context: Context) async -> Timeline<Entry> {
        let first = await snapshot(for: configuration, in: context)
        var entries = [first]
        if first.fresh, let stats = first.stats {
            entries.append(Entry(date: stats.updated.addingTimeInterval(first.live ? 300 : 3600),
                                 stats: stats, period: first.period))
        }
        return Timeline(entries: entries, policy: .after(first.date.addingTimeInterval(300)))
    }
}

func location(_ city: String, _ country: String) -> String {
    let letters = country.uppercased().unicodeScalars
    let flag = letters.count == 2 && letters.allSatisfy({ (65...90).contains($0.value) })
        ? letters.map { String(UnicodeScalar($0.value + 127397)!) }.joined() + " " : ""
    return flag + (city.isEmpty ? "—" : city)
}

struct Card: View {
    @Environment(\.widgetFamily) var family
    @Environment(\.colorScheme) var scheme
    @ScaledMetric(relativeTo: .caption) private var siteFontSize: CGFloat = 10
    let entry: Entry
    var small: Bool { family == .systemSmall }
    var large: Bool { family == .systemLarge }
    let navy = Color(.sRGB, red: 14/255, green: 19/255, blue: 40/255)
    let turquoise = Color(.sRGB, red: 1/255, green: 180/255, blue: 184/255)
    let mint = Color(red: 0, green: 0.75, blue: 0.65)

    func pill(_ name: String) -> some View {
        Text(verbatim: name).font(.system(size: siteFontSize, weight: .semibold))
            .truncationMode(.tail).padding(.horizontal, small ? 5 : 9).padding(.vertical, 3)
            .overlay { Capsule().strokeBorder(turquoise, lineWidth: 1) }
    }

    @ViewBuilder func graph(_ points: [Point]) -> some View {
        if let first = points.first, let last = points.last, let domain = Point.domain(points) {
            Chart(points, id: \.time) { p in
                LineMark(x: .value("Time", p.time), y: .value("Visitors", Double(p.value)))
                    .foregroundStyle(Color(.sRGB, red: 1, green: 99.0 / 255, blue: 3.0 / 255))
                    .lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .butt, lineJoin: .round))
            }
            .chartXScale(domain: first.time...last.time)
            .chartYScale(domain: domain)
            .chartXAxis(.hidden).chartYAxis(.hidden).padding(4)
            .frame(minWidth: small ? 60 : 108, maxWidth: .infinity)
            .frame(height: large ? 64 : 34)
        }
    }

    func device(_ icon: String, _ value: Int) -> some View {
        HStack(spacing: 2) { Image(systemName: icon); Text("\(value)") }.frame(width: large ? 44 : 36)
    }

    @ViewBuilder func live(_ stats: Stats) -> some View {
        HStack(spacing: 4) {
            Text(stats.visitors.map(String.init) ?? "—").font(.system(size: large ? 50 : 32, weight: .heavy))
                .minimumScaleFactor(0.5)
            if !small { Text("visitors").font(.caption) }
            if !large && stats.points.count >= 2 {
                graph(stats.points)
            } else {
                Spacer(minLength: 0)
            }
        }.frame(height: large ? 54 : 34)
        if large { graph(stats.points) }
        ForEach(Array(stats.places.prefix(large ? 4 : 2).enumerated()), id: \.offset) { _, p in
            Divider()
            HStack(spacing: 3) {
                Text(location(p.city, p.country)).bold()
                Spacer(minLength: 0)
                if !small {
                    device("iphone", p.phone)
                    device("desktopcomputer", p.desktop)
                    device("ipad", p.tablet)
                }
                Text("\(p.total)").bold().frame(minWidth: 17)
            }.accessibilityElement(children: .combine)
        }
        if large, !stats.places.isEmpty, stats.cityCount == stats.places.count {
            HStack(spacing: 3) {
                Text("Visits")
                Spacer(minLength: 0)
                device("iphone", stats.places.reduce(0) { $0 + $1.phone })
                device("desktopcomputer", stats.places.reduce(0) { $0 + $1.desktop })
                device("ipad", stats.places.reduce(0) { $0 + $1.tablet })
                Text("\(stats.places.reduce(0) { $0 + $1.total })").frame(minWidth: 17)
            }.bold().padding(.vertical, 4).background(mint.opacity(0.16), in: RoundedRectangle(cornerRadius: 6))
        }
        Spacer(minLength: 0)
        HStack {
            Text(small ? "5 min" : "5 min · visits by city" + (stats.cityCount > (large ? 4 : 2) ? " (+\(stats.cityCount - (large ? 4 : 2)))" : ""))
            Spacer()
            Text(stats.updated, style: .time)
        }.foregroundStyle(.secondary).font(.caption2)
    }

    @ViewBuilder func visits(_ stats: Stats, _ period: Period) -> some View {
        Label(period.label, systemImage: "calendar").padding(.horizontal, 7).padding(.vertical, 3)
            .background(.secondary.opacity(0.12), in: Capsule())
        if let report = stats.reports[period.rawValue] {
            if (small || large), let total = report.total {
                Text("\(total) visits").font(.title2.bold())
            }
            if report.rows.isEmpty { Text("No visits") }
            ForEach(Array(report.rows.prefix(large ? 5 : small ? 1 : 2).enumerated()), id: \.offset) { _, row in
                Divider()
                HStack {
                    Text(location(row.city, row.country)).bold().frame(maxWidth: .infinity, alignment: .leading)
                    if !small {
                        Text(row.source.isEmpty ? "—" : row.source).frame(maxWidth: .infinity, alignment: .leading)
                        if let time = row.time {
                            Text(Date(timeIntervalSince1970: Double(time)), format: .dateTime.day().month(.abbreviated))
                        }
                    }
                }
            }
        } else { Text("Data unavailable") }
        Spacer(minLength: 0)
    }

    @ViewBuilder func mini(_ stats: Stats) -> some View {
        let value = entry.live ? stats.visitors : stats.reports[entry.period?.rawValue ?? ""]?.total
        HStack {
            Text(value.map(String.init) ?? "—").font(.headline)
            pill(stats.name)
        }
        if entry.fresh, entry.live, let first = stats.places.first {
            Text("\(location(first.city, first.country)) · \(first.total)")
        } else if entry.fresh {
            Text(entry.period?.label ?? "5 min")
        } else {
            Label { Text(stats.updated, style: .relative) } icon: { Image(systemName: "clock") }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: large ? 7 : 2) {
            if family == .accessoryRectangular, let stats = entry.stats {
                mini(stats)
            } else {
                HStack(spacing: 4) {
                    if entry.live { Circle().fill(entry.fresh && entry.stats?.visitors != nil ? Color.green : .gray).frame(width: 8, height: 8) }
                    Text(!entry.fresh && entry.stats != nil ? "Snapshot" : (entry.live ? "Live" : "Last Visits")).font(small ? .caption.bold() : .headline).layoutPriority(1)
                    Spacer(minLength: 0)
                    if let stats = entry.stats, !small || entry.live { pill(stats.name) }
                }
                if let stats = entry.stats, entry.fresh {
                    if let period = entry.period { visits(stats, period) } else { live(stats) }
                } else if let stats = entry.stats {
                    Spacer(minLength: 0)
                    let value = entry.live ? stats.visitors : stats.reports[entry.period?.rawValue ?? ""]?.total
                    Text(value.map(String.init) ?? "—").font(.title.bold())
                    Text(entry.period?.label ?? "5 min").foregroundStyle(.secondary)
                    Label { Text(stats.updated, style: .relative) } icon: { Image(systemName: "clock") }
                        .font(.caption2).foregroundStyle(.secondary)
                    Spacer(minLength: 0)
                } else {
                    Spacer(minLength: 0)
                    Text("Open a site in the app, then edit the widget.").lineLimit(2)
                    Spacer(minLength: 0)
                }
                if small, !entry.live, let stats = entry.stats {
                    pill(stats.name)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }.font(large ? .subheadline : .caption).monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
            .foregroundStyle(scheme == .dark ? Color.white : navy)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .privacySensitive().containerBackground(for: .widget) { scheme == .dark ? navy : Color.white }
    }
}

struct Metrics<C: Selection>: Widget {
    var kind: String { C.self == LiveChoice.self ? "MatomoLive" : "MatomoVisits" }
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: C.self, provider: Provider<C>()) { Card(entry: $0) }
            .configurationDisplayName(kind == "MatomoLive" ? "Live" : "Last Visits")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular])
    }
}
@main struct MatomoWidgets: WidgetBundle {
    var body: some Widget {
        Metrics<LiveChoice>()
        Metrics<VisitsChoice>()
    }
}
