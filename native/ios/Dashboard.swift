import SwiftUI
import Combine
import UIKit
import Charts

private struct WebSite: Decodable, Identifiable {
    let id, name: String
}

private struct Ranked: Decodable {
    let label: String
    let value: Int
    var title: String { label.isEmpty ? "Untitled" : label }
}

private struct Recent: Decodable {
    let city, country, device, source: String
    let time: Double
    let latitude, longitude: Double?
    var name: String {
        let letters = country.uppercased().unicodeScalars
        let flag = letters.count == 2 && letters.allSatisfy { (65...90).contains($0.value) }
            ? letters.map { String(UnicodeScalar($0.value + 127397)!) }.joined() + "  " : ""
        return flag + (city.isEmpty ? "Unknown location" : city)
    }
    var icon: String {
        switch device {
        case "phone": "iphone"
        case "desktop": "desktopcomputer"
        case "tablet": "ipad"
        default: "questionmark.square.dashed"
        }
    }
}

private struct Pulse: Decodable {
    let visitors, phone, desktop, tablet, other: Int?
    let rows: [Recent]
}

private struct Summary: Decodable {
    let visitors, visits, views: Int?
    let change: Double?
    let series: [Int]
    let pages, channels: [Ranked]
    let live: Pulse
}

private struct CatalogGroup: Decodable, Identifiable {
    struct Item: Decodable, Identifiable {
        let id, title: String
    }
    let id, title: String
    let canOpen: Bool
    let items: [Item]
}

private struct ReportDetail: Decodable {
    struct Section: Decodable, Identifiable {
        struct Metric: Decodable, Identifiable { let id, title: String }
        struct Graph: Decodable {
            let staticAvailable, evolutionAvailable, busy, error: Bool
            let mode, metric: String
            let png: String?
            let choices: [Metric]
        }
        let graph: Graph?
        let chartsEnabled: Bool?
        struct Row: Decodable {
            let title, value, child: String
            let flag, symbol: String?
            let metricId: String?
            let chartValue: Double?
        }
        let id, title, date, metric: String
        let metrics: [Metric]
        let rows: [Row]
        let expanded: Bool?
        let more, error: Bool
    }
    let title: String
    let busy, error, canBack: Bool
    let sections: [Section]
}

private struct VisitState: Decodable {
    struct Field: Decodable {
        let title, value: String
        let link, host: String?
    }
    struct Row: Decodable, Identifiable { let id, title, subtitle, time: String }
    struct Selection: Decodable {
        let title: String
        let fields, actions: [Field]
        let id: String?
        let hasPrivate: Bool?
        let privateFields: [Field]?
    }
    let mode, period, segment: String
    let busy, error, canOlder, canNewer: Bool
    let counters: [Field]
    let rows: [Row]
    let selected: Selection?
}

private struct ScreenData: Decodable {
    let visits: VisitState?
    let filterFailed: Bool?
    let detail: ReportDetail?
    let catalog: [CatalogGroup]?
    let catalogBusy, catalogError: Bool?
    let period, name: String
    let busy: Bool
    let selected: String?
    let siteRevision: Int?
    let sites: [WebSite]
    let listing, siteError, failed: Bool?
    let start: String
    let seconds: Int
    let updated, liveUpdated: Double?
    let liveFailed: Bool?
    let pulse: Pulse?
    var activity: Pulse? { pulse ?? report?.live }
    var liveReceived: Date? { liveUpdated.map(Date.init(timeIntervalSince1970:)) }
    let report: Summary?
    var received: Date? { updated.map(Date.init(timeIntervalSince1970:)) }
}

private let teal = Color(red: 1/255, green: 180/255, blue: 184/255)
private let orangeLine = Color(red: 1, green: 99/255, blue: 3/255)
private let ink = Color(red: 14/255, green: 19/255, blue: 40/255)
private let palette = [teal, orangeLine, Color(red: 83/255, green: 98/255, blue: 178/255),
                       Color(red: 246/255, green: 191/255, blue: 77/255), Color.gray, Color.purple, Color.blue]
private let intervals = ["today", "yesterday", "last7", "last30"]
private let periods = ["today": "Today", "yesterday": "Yesterday", "last7": "Last 7 days", "last30": "Last 30 days"]
private func countText(_ number: Int?) -> String {
    number?.formatted(.number) ?? "—"
}
private func percent(_ number: Double) -> String {
    (number / 100).formatted(.percent.precision(.fractionLength(1)))
}

private extension View {
    @ViewBuilder func glassControl() -> some View {
        if #available(iOS 26.0, *) {
            self.glassEffect(.regular.interactive(), in: Capsule())
        } else {
            self.background(.regularMaterial, in: Capsule())
        }
    }
}

// The app retains the Titanium window. Its view controller owns this child.
@MainActor private final class DashboardState: ObservableObject {
    @Published var data: ScreenData
    init(_ data: ScreenData) { self.data = data }
    func action(_ name: String, _ value: String = "") {
        NotificationCenter.default.post(name: .init("MatomoDashboardAction"), object: nil,
                                         userInfo: ["action":name, "value":value])
    }
}

@available(iOS 17.0, *)
@MainActor @objc(MatomoDashboard) final class MatomoDashboard: NSObject {
    private static weak var host: UIHostingController<Dashboard>?
    @objc static func render(_ message: NSDictionary) {
        guard let json = message["json"] as? String else { return }
        if json == "close" {
            host?.willMove(toParent: nil)
            host?.view.removeFromSuperview()
            host?.removeFromParent()
            host = nil
            return
        }
        guard let data = try? JSONDecoder().decode(ScreenData.self, from: Data(json.utf8)),
              let anchor = message["anchor"] as? UIView else { return }
        if let host, host.view.superview === anchor {
            host.rootView.model.data = data
            anchor.bringSubviewToFront(host.view)
            return
        }
        var responder: UIResponder? = anchor
        while responder != nil && !(responder is UIViewController) { responder = responder?.next }
        guard let parent = responder as? UIViewController else { return }
        let child = UIHostingController(rootView: Dashboard(model: DashboardState(data)))
        parent.addChild(child)
        child.view.frame = anchor.bounds
        child.view.autoresizingMask = [.flexibleWidth,.flexibleHeight]
        anchor.addSubview(child.view)
        child.didMove(toParent: parent)
        host = child
    }
}

private enum Panel: Identifiable {
    case pages, cities, visits, widgets
    case detail(String, String, String)
    var id: String { title }
    var title: String {
        switch self {
        case .pages: "Popular pages"
        case .cities: "Visits by city"
        case .visits: "Recent visits"
        case .widgets: "Widgets"
        case .detail(let name, _, _): name
        }
    }
}

@available(iOS 17.0, *)
private struct ReportGraph: View {
    let section: ReportDetail.Section
    let graph: ReportDetail.Section.Graph
    let fullscreen: Bool
    let busy: Bool
    let action: (String, String) -> Void
    let toggle: () -> Void
    @State private var controls = true
    @State private var rotated = false
    @State private var zoom: CGFloat = 1
    @GestureState private var pinch: CGFloat = 1
    @State private var image: UIImage?

    private var mode: String {
        if !graph.staticAvailable { return "evolution" }
        return graph.evolutionAvailable ? graph.mode : "static"
    }

    private var label: String {
        let metric = graph.choices.first { $0.id == graph.metric }?.title
            ?? section.metrics.first { $0.id == section.metric }?.title ?? graph.metric
        return [section.title, section.date, mode == "static" ? "Static graph" : "Evolution graph", metric]
            .filter { !$0.isEmpty }.joined(separator: ", ")
    }

    private func load(_ value: String) {
        action("detailGraph", section.id + "|" + value)
    }

    var body: some View {
        if fullscreen {
            VStack(spacing: 0) {
                if controls || graph.busy || graph.error || image == nil {
                    HStack {
                        Text(section.title).font(.headline).lineLimit(1)
                        Spacer()
                        Button("Close", action: toggle).frame(minHeight: 44)
                    }.padding(.horizontal)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack {
                            selectors
                            Button("Rotate", systemImage: "rotate.right") { rotated.toggle() }
                            Button("Zoom out", systemImage: "minus.magnifyingglass") { zoom = max(1, zoom / 2) }
                            Button("Zoom in", systemImage: "plus.magnifyingglass") { zoom = min(6, zoom * 2) }
                        }.buttonStyle(.bordered).padding(.horizontal).frame(minHeight: 44)
                    }
                }
                content.frame(maxWidth: .infinity, maxHeight: .infinity)
            }.background(Color(uiColor: .systemBackground).ignoresSafeArea())
                .accessibilityAddTraits(.isModal)
        } else {
            VStack(alignment: .leading) {
                selectors
                content
            }
        }
    }

    @ViewBuilder private var selectors: some View {
        Group {
            if graph.staticAvailable && graph.evolutionAvailable {
                Picker("Graph type", selection: Binding(get: { mode }, set: { load($0) })) {
                    Text("Static").tag("static")
                    Text("Evolution").tag("evolution")
                }.pickerStyle(.segmented).frame(minWidth: 190)
            }
            if !graph.choices.isEmpty {
                Picker("Graph metric", selection: Binding(get: { graph.metric }, set: { choice in
                    action("detailGraphMetric", section.id + "|" + choice)
                })) {
                    ForEach(graph.choices) { choice in Text(choice.title).tag(choice.id) }
                }.pickerStyle(.menu)
            }
        }.disabled(busy || graph.busy)
    }

    private var content: some View {
        Group {
            if graph.busy {
                ProgressView("Loading graph…")
            } else if graph.error || image == nil {
                let failed = graph.error || graph.png?.isEmpty == false
                Button(failed ? "Retry graph" : "Load graph", systemImage: "chart.xyaxis.line") {
                    load(mode)
                }.disabled(busy).frame(minHeight: 44).accessibilityHint(Text(label))
            } else if let image {
                if fullscreen {
                    viewer(image)
                } else {
                    Button(action: toggle) {
                        VStack {
                            Image(uiImage: image).resizable().scaledToFit()
                            Label("Expand graph", systemImage: "arrow.up.left.and.arrow.down.right")
                        }
                    }.accessibilityLabel(Text("Expand graph, " + label))
                }
            }
        }.onChange(of: [section.id, section.date, section.metric, graph.metric, mode,
                        graph.busy || graph.error ? "" : graph.png ?? ""], initial: true) { _, values in
            controls = true
            zoom = 1
            rotated = false
            image = nil
            if let png = values.last, !png.isEmpty, let bytes = Data(base64Encoded: png) {
                image = UIImage(data: bytes)
            }
        }
    }

    private func viewer(_ image: UIImage) -> some View {
        GeometryReader { geometry in
            let size = geometry.size
            let scale = min(6, max(1, zoom * pinch))
            ScrollView([.horizontal, .vertical]) {
                Image(uiImage: image).resizable().scaledToFit()
                    .frame(width: (rotated ? size.height : size.width) * scale,
                           height: (rotated ? size.width : size.height) * scale)
                    .rotationEffect(.degrees(rotated ? 90 : 0))
                    .frame(width: size.width * scale, height: size.height * scale)
                    .contentShape(Rectangle())
                    .onTapGesture { controls.toggle() }
                    .accessibilityLabel(Text(label))
                    .accessibilityAction(named: Text("Toggle controls")) { controls.toggle() }
                    .accessibilityAction(named: Text("Close graph")) { toggle() }
            }.simultaneousGesture(MagnifyGesture()
                .updating($pinch) { value, state, _ in state = value.magnification }
                .onEnded { zoom = min(6, max(1, zoom * $0.magnification)) })
        }
    }
}

@available(iOS 17.0, *)
private struct ReportPage: View {
    let detail: ReportDetail
    let expandGraph: (String) -> Void
    let filterFailed: Bool
    let action: (String, String) -> Void
    @State private var query = ""

    var body: some View {
        VStack(spacing: 8) {
            HStack {
                Button {
                    action(detail.canBack ? "detailBack" : "detailClose", "")
                } label: {
                    Label(detail.canBack ? "Back" : "Reports", systemImage: "chevron.left")
                }
                Spacer()
                if detail.busy { ProgressView("Loading report").labelsHidden() }
                if detail.canBack { Button("Close") { action("detailClose", "") } }
            }.frame(minHeight: 44)
            Text(detail.title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
                .frame(maxWidth: .infinity, alignment: .leading)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    Button("Date", systemImage: "calendar") { action("detailDate", "") }
                    Button("Segment", systemImage: "line.3.horizontal.decrease.circle") { action("detailSegment", "") }
                    Button("Advanced", systemImage: "slider.horizontal.3") { action("detailAdvanced", "") }
                }.buttonStyle(.bordered).frame(minHeight: 44)
            }
            if filterFailed {
                Text("Couldn’t open filter. Try again.").font(.footnote).foregroundStyle(.red)
            }
            TextField("Search loaded rows", text: $query).textFieldStyle(.roundedBorder)
                .autocorrectionDisabled()
            ScrollViewReader { reader in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 16) {
                    if detail.error || detail.sections.contains(where: { $0.error }) {
                        Button("Couldn’t load all reports. Retry", systemImage: "arrow.clockwise") {
                            action("detailRetry", "")
                        }.frame(minHeight: 44)
                    } else if detail.sections.isEmpty && !detail.busy {
                        Text("No data available")
                    }
                    ForEach(detail.sections) { section in
                        ReportCard(section: section, canFocus: detail.sections.count > 1, expandGraph: expandGraph, query: $query, busy: detail.busy, action: { name, value in
                            action(name, value)
                            if name == "detailLess" {
                                DispatchQueue.main.async { reader.scrollTo("page-" + value, anchor: .bottom) }
                            }
                        })
                    }
                }.disabled(detail.busy)
            }.scrollDismissesKeyboard(.immediately)
                .id(detail.title)
            }
        }.padding(.horizontal)
            .onChange(of: detail.title) { _, _ in query = "" }
    }
}

@available(iOS 17.0, *)
private struct ReportCard: View {
    typealias Row = ReportDetail.Section.Row
    let section: ReportDetail.Section
    let canFocus: Bool
    let expandGraph: (String) -> Void
    @Binding var query: String
    let busy: Bool
    let action: (String, String) -> Void

    var body: some View {
        let search = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let rows = section.rows.filter {
            search.isEmpty || $0.title.localizedStandardContains(search) || $0.value.localizedStandardContains(search)
        }
        VStack(alignment: .leading, spacing: 8) {
            if canFocus {
                Button {
                    query = ""
                    action("detailFocus", section.id)
                } label: {
                    HStack {
                        Text(section.title).font(.headline).multilineTextAlignment(.leading)
                        Spacer()
                        Image(systemName: "chevron.right").accessibilityHidden(true)
                    }.frame(minHeight: 44).contentShape(Rectangle())
                }.accessibilityHint("Open report").accessibilityAddTraits(.isHeader)
            } else {
                Text(section.title).font(.headline).accessibilityAddTraits(.isHeader)
            }
            if !section.date.isEmpty { Text(section.date).font(.subheadline).foregroundStyle(.secondary) }
            if !section.metrics.isEmpty {
                Picker("Metric", selection: Binding(get: { section.metric }, set: { metric in
                    action("detailMetric", section.id + "|" + metric)
                })) {
                    ForEach(section.metrics) { metric in Text(metric.title).tag(metric.id) }
                }.pickerStyle(.menu).frame(minHeight: 44)
            }
            if section.error { Label("Report unavailable", systemImage: "exclamationmark.triangle") }
            if rows.isEmpty && !busy && !section.error {
                Text(search.isEmpty ? "No data available" : "No matching rows").foregroundStyle(.secondary)
            }
            if let graph = section.graph, graph.staticAvailable || graph.evolutionAvailable {
                ReportGraph(section: section, graph: graph, fullscreen: false, busy: busy,
                            action: action, toggle: { expandGraph(section.id) })
            }
            if section.chartsEnabled != false { chart(rows) }
            if section.metrics.isEmpty && section.rows.contains(where: { $0.metricId?.isEmpty == false }) {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 10)], spacing: 10) {
                    ForEach(0..<rows.count, id: \.self) { index in
                        let row = rows[index]
                        if let metricId = row.metricId, !metricId.isEmpty {
                            metricTile(row, metricId: metricId)
                        } else {
                            reportRow(row)
                        }
                    }
                }
            } else {
                ForEach(0..<rows.count, id: \.self) { index in
                    Divider()
                    reportRow(rows[index])
                }
            }
            if section.expanded == true {
                Button("Show less") { action("detailLess", section.id) }.frame(minHeight: 44)
            }
            if section.more {
                Button("Show more") { action("detailMore", section.id) }.frame(minHeight: 44).id("page-" + section.id)
            }
        }.padding().frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private func metricTile(_ row: Row, metricId: String) -> some View {
        let selected = section.metric == metricId
        return Button {
            action("detailMetric", section.id + "|" + metricId)
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .top) {
                    Text(row.title).font(.subheadline).multilineTextAlignment(.leading)
                    Spacer(minLength: 4)
                    Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                        .foregroundStyle(selected ? Color.accentColor : Color.secondary)
                        .accessibilityHidden(true)
                }
                Text(row.value).font(.title3.bold()).monospacedDigit()
            }.padding(12).frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
                .background(Color(uiColor: .systemBackground), in: RoundedRectangle(cornerRadius: 12))
                .overlay {
                    RoundedRectangle(cornerRadius: 12)
                        .strokeBorder(selected ? Color.accentColor : Color.clear, lineWidth: 2)
                }.contentShape(Rectangle())
        }.buttonStyle(.plain)
            .accessibilityLabel(Text(row.title))
            .accessibilityValue(Text(row.value))
            .accessibilityAddTraits(selected ? .isSelected : [])
            .accessibilityHint("Select this report metric")
    }

    @ViewBuilder private func reportRow(_ row: Row) -> some View {
        if row.child.isEmpty {
            line(row)
        } else {
            Button {
                query = ""
                action("detailChild", section.id + "|" + row.child)
            } label: { line(row) }.accessibilityHint("Show breakdown")
        }
    }

    func line(_ row: Row) -> some View {
        HStack {
            if let flag = row.flag {
                Text(flag).accessibilityHidden(true)
            } else if let symbol = row.symbol, let icon = [
                "browser": "globe", "system": "cpu", "tablet": "ipad",
                "phone": "iphone", "desktop": "desktopcomputer"
            ][symbol] {
                Image(systemName: icon).foregroundStyle(.secondary)
                    .frame(width: 24).accessibilityHidden(true)
            }
            Text(row.title).multilineTextAlignment(.leading)
            Spacer()
            Text(row.value).monospacedDigit().fontWeight(.semibold)
            if !row.child.isEmpty { Image(systemName: "chevron.right").accessibilityHidden(true) }
        }.frame(minHeight: 44).contentShape(Rectangle()).accessibilityElement(children: .combine)
    }

    @ViewBuilder func chart(_ rows: [Row]) -> some View {
        let sample = Array(rows.prefix(8))
        if !sample.isEmpty && sample.allSatisfy({ $0.chartValue != nil }) {
            Chart(0..<sample.count, id: \.self) { index in
                let row = sample[index]
                BarMark(x: .value("Row", String(index + 1)), y: .value("Value", row.chartValue ?? 0))
                    .foregroundStyle(teal)
                    .accessibilityLabel(Text(row.title))
                    .accessibilityValue(Text(row.value))
            }.frame(height: 140)
            Text("First \(sample.count) rows in order").font(.caption).foregroundStyle(.secondary)
        }
    }
}

@available(iOS 17.0, *)
private struct VisitPage: View {
    let visits: VisitState
    let filterFailed: Bool
    let action: (String, String) -> Void
    @State private var query = ""
    private struct Destination: Identifiable {
        let id, host, visitID: String
    }
    @State private var destination: Destination?
    @State private var revealedID: String?
    private var title: String { visits.mode == "live" ? "Live visitors" : "Visitor log" }
    private var background: Color { Color(uiColor: .secondarySystemBackground) }
    private var matches: [VisitState.Row] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if term.isEmpty { return visits.rows }
        return visits.rows.filter {
            $0.title.localizedStandardContains(term) || $0.subtitle.localizedStandardContains(term)
                || $0.time.localizedStandardContains(term)
        }
    }

    var body: some View {
        VStack(spacing: 4) {
            HStack {
                if visits.selected != nil {
                    Button("Back", systemImage: "chevron.left") { action("visitBack", "") }
                }
                Text(title).font(.headline).accessibilityAddTraits(.isHeader)
                Spacer()
                if visits.busy { ProgressView().accessibilityLabel("Loading visits") }
                Button("Close") { action("visitClose", "") }
            }.frame(minHeight: 44)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    Button("Refresh", systemImage: "arrow.clockwise") { action("visitRefresh", "") }
                    Button("Date", systemImage: "calendar") { action("visitDate", "") }
                    Button("Segment", systemImage: "line.3.horizontal.decrease.circle") { action("visitSegment", "") }
                }.buttonStyle(.bordered).disabled(visits.busy).frame(minHeight: 44)
            }
            if filterFailed { Text("Couldn’t open filter. Try again.").font(.footnote) }
            if visits.error {
                Button("Couldn’t load visits. Retry", systemImage: "arrow.clockwise") {
                    action("visitRefresh", "")
                }.disabled(visits.busy).frame(minHeight: 44)
            }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    if !visits.period.isEmpty { Label(visits.period, systemImage: "calendar").font(.subheadline) }
                    if !visits.segment.isEmpty { Label(visits.segment, systemImage: "person.2").font(.subheadline) }
                    if let selected = visits.selected {
                        timeline(selected)
                    } else {
                        visitorList
                    }
                }.padding(.vertical, 8)
            }.scrollDismissesKeyboard(.immediately).id(visits.selected != nil)
        }.padding(.horizontal)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color(uiColor: .systemBackground).ignoresSafeArea())
            .accessibilityAddTraits(.isModal)
            .onReceive(NotificationCenter.default.publisher(for: UIApplication.willResignActiveNotification)) { _ in
                revealedID = nil
                destination = nil
            }
            .onChange(of: visits.selected?.id) { _, _ in
                revealedID = nil
                destination = nil
            }
            .alert(item: $destination) { target in
                Alert(title: Text("Open in browser?"), message: Text(verbatim: target.host),
                      primaryButton: .default(Text("Open")) {
                          guard let current = visits.selected, current.id == target.visitID else { return }
                          let fields = current.fields + current.actions + (current.privateFields ?? [])
                          guard fields.contains(where: { $0.link == target.id && $0.host == target.host }) else { return }
                          action("visitLink", target.id)
                      }, secondaryButton: .cancel())
            }
            .accessibilityAction(.escape) { action(visits.selected == nil ? "visitClose" : "visitBack", "") }
    }

    @ViewBuilder private var visitorList: some View {
        let rows = matches
        if !visits.counters.isEmpty {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 135))]) {
                ForEach(0..<visits.counters.count, id: \.self) { index in
                    let counter = visits.counters[index]
                    VStack(alignment: .leading) {
                        Text(counter.title).font(.subheadline).foregroundStyle(.secondary)
                        Text(counter.value).font(.title2.bold()).monospacedDigit()
                    }.padding().frame(maxWidth: .infinity, alignment: .leading)
                        .background(background, in: RoundedRectangle(cornerRadius: 14))
                        .accessibilityElement(children: .combine)
                }
            }
        }
        TextField("Search loaded visits", text: $query).textFieldStyle(.roundedBorder).autocorrectionDisabled()
        if rows.isEmpty && !visits.busy && !visits.error {
            Text(visits.rows.isEmpty ? "No visits available" : "No matching visits").foregroundStyle(.secondary)
        }
        ForEach(rows) { row in
            Button { action("visitSelect", row.id) } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(row.title).font(.headline)
                        Text(row.subtitle).font(.subheadline).foregroundStyle(.secondary)
                        Text(row.time).font(.caption).foregroundStyle(.secondary)
                    }.multilineTextAlignment(.leading)
                    Spacer()
                    Image(systemName: "chevron.right").accessibilityHidden(true)
                }.padding().background(background, in: RoundedRectangle(cornerRadius: 14))
            }.buttonStyle(.plain).accessibilityHint("Show visit details and actions")
        }
        if visits.canNewer || visits.canOlder {
            HStack {
                Button("Newer visits", systemImage: "chevron.left") { action("visitNewer", "") }
                    .disabled(!visits.canNewer)
                Spacer()
                Button("Older visits", systemImage: "chevron.right") { action("visitOlder", "") }
                    .disabled(!visits.canOlder)
            }.frame(minHeight: 44).disabled(visits.busy)
        }
    }

    @ViewBuilder private func browserButton(_ field: VisitState.Field) -> some View {
        if let link = field.link, !link.isEmpty, let host = field.host, !host.isEmpty,
           let id = visits.selected?.id, !id.isEmpty {
            Button("Open in browser", systemImage: "safari") {
                destination = Destination(id: link, host: host, visitID: id)
            }.frame(minHeight: 44).disabled(visits.busy)
                .accessibilityLabel(Text("Open in browser, \(host)"))
                .accessibilityHint("Asks for confirmation first")
        }
    }

    private func visitField(_ field: VisitState.Field) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            LabeledContent(field.title, value: field.value).accessibilityElement(children: .combine)
            browserButton(field)
        }
    }

    @ViewBuilder private func timeline(_ selected: VisitState.Selection) -> some View {
        Text(selected.title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
        ForEach(0..<selected.fields.count, id: \.self) { index in
            visitField(selected.fields[index])
        }
        if selected.hasPrivate == true, let id = selected.id, !id.isEmpty {
            let fields = selected.privateFields ?? []
            let shown = revealedID == id && !fields.isEmpty
            Button(shown ? "Hide private details" : "Show private details",
                   systemImage: shown ? "eye.slash" : "eye") {
                revealedID = shown ? nil : id
                action("visitPrivacy", id)
            }.frame(minHeight: 44).disabled(visits.busy)
                .accessibilityValue(shown ? "Visible" : "Hidden")
            if shown {
                ForEach(0..<fields.count, id: \.self) { index in
                    visitField(fields[index]).privacySensitive()
                }
            }
        }
        Text("Visit actions").font(.headline).accessibilityAddTraits(.isHeader)
        if selected.actions.isEmpty { Text("No recorded actions").foregroundStyle(.secondary) }
        ForEach(0..<selected.actions.count, id: \.self) { index in
            let item = selected.actions[index]
            HStack(alignment: .top) {
                VStack(spacing: 3) {
                    Circle().fill(teal).frame(width: 10, height: 10)
                    if index + 1 < selected.actions.count { Rectangle().fill(teal).frame(width: 2) }
                }.padding(.top, 5).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(item.title).fontWeight(.semibold)
                        Text(item.value).foregroundStyle(.secondary)
                    }.accessibilityElement(children: .combine)
                    browserButton(item)
                }.padding(.bottom, 8)
            }.fixedSize(horizontal: false, vertical: true)
        }
    }
}

@available(iOS 17.0, *)
private struct Dashboard: View {
    @ObservedObject var model: DashboardState
    @Environment(\.colorScheme) var scheme
    @State private var tab: Int
    init(model: DashboardState) {
        self.model = model
        let start = model.data.start
        _tab = State(initialValue: start == "live" ? 1 : start == "reports" ? 2 : 0)
    }
    @State private var graphID: String?
    private var graphSection: ReportDetail.Section? {
        guard tab == 2, let graphID else { return nil }
        return data.detail?.sections.first {
            $0.id == graphID && ($0.graph?.staticAvailable == true || $0.graph?.evolutionAvailable == true)
        }
    }
    @State private var panel: Panel?
    @State private var filteringSites = false
    @State private var siteQuery = ""
    @State private var reportQuery = ""
    @State private var expanded = Set<String>()
    @AppStorage("matomo.appearance") private var appearance = 0
    private var data: ScreenData { model.data }
    private var accent: Color { scheme == .dark ? Color.cyan : Color(red: 0, green: 0.42, blue: 0.44) }
    private var titleColor: Color { scheme == .dark ? .white : ink }
    private var interval: String { periods[data.period] ?? "Period" }
    private var muted: Color { Color(uiColor: .secondarySystemBackground) }
    private let labels = ["Home","Live","Reports","More"]
    private let icons = ["house","antenna.radiowaves.left.and.right","chart.bar","ellipsis"]

    private let screens = ["home", "live", "reports", "visits"]
    private let screenLabels = ["Home", "Live", "Reports", "Visitor log"]
    private let refreshSeconds = [5, 10, 15, 30, 45, 60, 90, 120]

    var body: some View {
        TabView(selection: $tab) {
            ForEach(0..<4, id: \.self) { index in
                Group {
                    if index == 2, let detail = data.detail {
                        ReportPage(detail: detail, expandGraph: { graphID = $0 }, filterFailed: data.filterFailed == true, action: model.action)
                    } else {
                        page(index)
                    }
                }.tabItem { Label(labels[index], systemImage: icons[index]) }.tag(index)
            }
        }
        .allowsHitTesting(graphSection == nil && data.visits == nil)
        .accessibilityHidden(graphSection != nil || data.visits != nil)
        .overlay {
            if let visits = data.visits {
                VisitPage(visits: visits, filterFailed: data.filterFailed == true, action: model.action)
                    .id(data.siteRevision)
            } else if let section = graphSection, let graph = section.graph {
                ReportGraph(section: section, graph: graph, fullscreen: true, busy: data.detail?.busy == true,
                            action: model.action, toggle: { graphID = nil })
                    .id(section.id)
                    .accessibilityAction(.escape) { graphID = nil }
            }
        }
        .onChange(of: graphSection?.id) { _, id in if id == nil { graphID = nil } }
        .onAppear { model.action("ready") }
        .onChange(of: tab) { _, new in
            model.action("live", new == 1 ? "1" : "0")
            model.action("catalog", new == 2 ? "1" : "0")
        }
        .onChange(of: data.catalog?.first?.id) { _, _ in expanded.removeAll() }
        .onChange(of: data.siteRevision) { _, _ in
            graphID = nil
            panel = nil
            reportQuery = ""
            filteringSites = false
            siteQuery = ""
        }
        .task(id: data.siteRevision) {
            if data.selected?.isEmpty == false { model.action("sites") }
        }
        .sheet(item: $panel) { item in sheet(item) }
        .preferredColorScheme(appearance == 0 ? nil : appearance == 1 ? .light : .dark)
        .tint(accent)
    }

    func page(_ index: Int) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Menu { siteOptions } label: {
                        HStack(spacing: 7) {
                            Image(systemName: "globe").foregroundStyle(accent)
                            Text(data.name.isEmpty ? "Choose site" : data.name).lineLimit(1)
                            Image(systemName: "chevron.down").font(.caption2.bold())
                        }.font(.subheadline.weight(.medium)).padding(.horizontal, 13).padding(.vertical, 8)
                            .overlay { Capsule().strokeBorder(teal, lineWidth: 1) }
                            .frame(minHeight: 44)
                    }.accessibilityLabel("Choose site").accessibilityValue(data.name)
                    Spacer(minLength: 8)
                    if data.busy { ProgressView().controlSize(.small) }
                    Menu {
                        Button("Refresh now", systemImage: "arrow.clockwise") { model.action("refresh") }
                        Menu("Choose site", systemImage: "globe") { siteOptions }
                        Menu("Period", systemImage: "calendar") { periodOptions }
                        Button("Settings", systemImage: "slider.horizontal.3") { model.action("settings") }
                    } label: {
                        Image(systemName: "slider.horizontal.3").frame(width: 38, height: 38).glassControl()
                            .frame(width: 44, height: 44)
                    }.accessibilityLabel("Dashboard options")
                }
                if filteringSites {
                    HStack {
                        TextField("Search sites", text: $siteQuery).textFieldStyle(.roundedBorder)
                            .autocorrectionDisabled()
                        Menu("Results") { siteOptions }
                        Button("Cancel") { filteringSites = false; siteQuery = "" }
                    }.frame(minHeight: 44)
                }
                HStack {
                    Text(["Overview","Live","Reports","More"][index])
                        .font(.largeTitle.bold()).tracking(-1.3).minimumScaleFactor(0.8).accessibilityAddTraits(.isHeader)
                    Spacer()
                    if index == 1 { freshness }
                }
                if index == 0 || index == 2 {
                    Menu { periodOptions } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "calendar")
                            Text(index == 2 ? "Channels · " + interval : interval)
                            Image(systemName: "chevron.down").font(.caption2)
                        }.font(.subheadline.weight(.semibold)).padding(.horizontal, 13)
                            .padding(.vertical, 8).glassControl().frame(minHeight: 44)
                    }.accessibilityLabel("Report period").accessibilityValue(interval)
                }
                if index == 3 { more }
                else if data.name.isEmpty {
                    Button("Choose account and server") { model.action("accounts") }.foregroundStyle(accent)
                } else {
                    if index == 2 { reportCatalog }
                    if (index == 1 ? data.liveFailed : data.failed) == true {
                        Button { model.action("refresh") } label: {
                            Label("Refresh failed. Try again", systemImage: "arrow.clockwise")
                                .foregroundStyle(accent).frame(minHeight: 44)
                        }
                    }
                    if index == 1 {
                        command("Live visitors", "antenna.radiowaves.left.and.right") { model.action("realTime") }
                        command("Visitor log", "person.2") { model.action("visits") }
                    }
                    if index == 1, let activity = data.activity {
                        live(activity)
                    } else if index != 1, let report = data.report {
                        if index == 0 { overview(report) } else { channels(report) }
                    } else if data.busy {
                        ProgressView("Loading Matomo…").frame(maxWidth: .infinity, minHeight: 180)
                    }
                    if let stamp = index == 1 ? data.liveReceived : data.received {
                        Text("Updated at \(stamp.formatted(date: .omitted, time: index == 1 ? .standard : .shortened))")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .frame(maxWidth: 680, alignment: .leading)
            .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 25)
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.plain).foregroundStyle(titleColor)
        .background(alignment: .topLeading) {
            ZStack(alignment: .topLeading) {
                Color(uiColor: .systemBackground)
                RadialGradient(colors: [teal.opacity(0.16), .clear], center: .topLeading,
                               startRadius: 0, endRadius: 245).frame(height: 240)
            }.ignoresSafeArea()
        }
        .refreshable { await MainActor.run { model.action("refresh") } }
    }

    var freshness: some View {
        TimelineView(.periodic(from: .now, by: 15)) { clock in
            let valid = data.activity?.visitors != nil && data.liveFailed != true &&
                clock.date.timeIntervalSince(data.liveReceived ?? .distantPast) < 300
            Label(valid ? "Last 5 min" : "Update pending", systemImage: "circle.fill")
                .font(.caption.bold()).foregroundStyle(valid ? accent : .secondary)
        }
    }

    @ViewBuilder var siteOptions: some View {
        if data.listing == true { Text("Loading sites…") }
        if data.siteError == true { Text("Could not load sites.") }
        let matches = data.sites.filter { siteQuery.isEmpty || $0.name.localizedStandardContains(siteQuery) }
        if !filteringSites {
            Button("Search sites", systemImage: "magnifyingglass") { filteringSites = true }
        }
        if matches.isEmpty && data.listing != true && data.siteError != true { Text("No matching sites") }
        ForEach(matches) { site in
            Button {
                model.action("select", site.id)
            } label: {
                if data.selected == site.id { Label(site.name, systemImage: "checkmark") }
                else { Text(site.name) }
            }
        }
        Divider()
        Button("All sites", systemImage: "globe") { model.action("chooser") }
        Button("Switch account", systemImage: "person.crop.circle") { model.action("accounts") }
        Button("Refresh sites", systemImage: "arrow.clockwise") { model.action("sites") }
            .disabled(data.listing == true)
    }

    var periodOptions: some View {
        ForEach(intervals, id: \.self) { key in
            Button {
                model.action("period", key)
            } label: {
                if data.period == key { Label(periods[key]!, systemImage: "checkmark") }
                else { Text(periods[key]!) }
            }
        }
    }

    func section(_ title: String, _ item: Panel) -> some View {
        HStack {
            Text(title).font(.title3.bold()).tracking(-0.5)
            Spacer()
            Button("See all") { panel = item }.accessibilityLabel("See all \(title)").foregroundStyle(accent).font(.subheadline.weight(.medium))
                .frame(minHeight: 44)
        }
    }

    func metric(_ label: String, _ value: Int?) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.subheadline).foregroundStyle(.secondary)
            Text(countText(value)).font(.title2.bold()).monospacedDigit().minimumScaleFactor(0.65)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder func overview(_ r: Summary) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text("Unique visitors").foregroundStyle(.secondary)
            HStack(spacing: 12) {
                Text(countText(r.visitors)).font(.largeTitle.bold()).fontWidth(.standard)
                    .monospacedDigit().minimumScaleFactor(0.6)
                if let change = r.change {
                    Button { panel = .detail("Comparison", "Unique visitors compared with the previous period", percent(change)) } label: {
                        Label(percent(abs(change)), systemImage: change > 0 ? "arrow.up.right" : change < 0 ? "arrow.down.right" : "minus")
                            .font(.subheadline.bold()).padding(.horizontal, 9).padding(.vertical, 5)
                            .background((change < 0 ? Color.red : teal).opacity(0.13), in: Capsule())
                            .foregroundStyle(change < 0 ? Color.red : accent).frame(minHeight: 44)
                    }
                }
            }
        }
        if r.series.count >= 2, let stamp = data.received {
            Evolution(values: r.series, end: stamp, period: data.period)
                .id(data.period + data.name)
        } else { Text("Daily data unavailable").font(.footnote).foregroundStyle(.secondary) }
        HStack(spacing: 16) {
            metric("Visits",r.visits)
            Divider()
            metric("Pageviews",r.views)
        }.padding(16).background(muted, in: RoundedRectangle(cornerRadius: 19))
        section("Popular pages", .pages)
        pages(Array(r.pages.prefix(3)))
    }

    @ViewBuilder func pages(_ items: [Ranked]) -> some View {
        if items.isEmpty { Text("No pages available").foregroundStyle(.secondary) }
        ForEach(Array(items.enumerated()), id: \.offset) { _, row in
            Button { panel = .detail(row.title, interval + " • Pageviews", countText(row.value)) } label: {
                HStack {
                    Image(systemName: "doc.text").foregroundStyle(accent).frame(width: 34, height: 34)
                        .background(muted, in: RoundedRectangle(cornerRadius: 10))
                    Text(row.title).fontWeight(.medium).lineLimit(2)
                    Spacer()
                    Text(countText(row.value)).monospacedDigit().bold()
                    Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
                }.frame(minHeight: 44).contentShape(Rectangle())
            }
            Divider()
        }
    }

    @ViewBuilder func live(_ value: Pulse) -> some View {
        HStack {
            Text(countText(value.visitors)).font(.largeTitle.bold()).monospacedDigit()
            Text("visitors in the\nlast 5 min").font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
        }
        Button { panel = .cities } label: {
            World(rows: value.rows).aspectRatio(2.4, contentMode: .fit)
                .accessibilityLabel("View visits by city")
        }
        HStack(spacing: 8) {
            device("iphone", "Phone", value.phone)
            Divider()
            device("desktopcomputer", "Desktop", value.desktop)
            Divider()
            device("ipad", "Tablet", value.tablet)
        }.padding(.vertical, 13).background(muted, in: RoundedRectangle(cornerRadius: 18))
        Text(value.phone == nil ? "Partial sample • device counts unavailable" :
                ((value.other ?? 0) > 0 ? "Visits by device • other: \(value.other ?? 0)" : "Visits by device"))
            .font(.caption).foregroundStyle(.secondary)
        section("Recent visits", .visits)
        visits(Array(value.rows.prefix(3)))
    }

    func device(_ icon: String, _ title: String, _ n: Int?) -> some View {
        Button { panel = .detail(title, "Visits in the last 5 minutes", countText(n)) } label: {
            VStack(spacing: 5) {
                HStack(spacing: 5) {
                    Image(systemName: icon).foregroundStyle(accent)
                    Text(countText(n)).font(.title3.bold()).monospacedDigit()
                }
                Text(title).foregroundStyle(.secondary).font(.subheadline)
            }.frame(maxWidth: .infinity, minHeight: 44)
        }
    }

    @ViewBuilder func visits(_ rows: [Recent]) -> some View {
        if rows.isEmpty { Text("No visits available").foregroundStyle(.secondary) }
        ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
            let date = Date(timeIntervalSince1970: row.time)
            let origin = row.source.isEmpty ? "Unknown source" : row.source
            Button { panel = .detail(row.name, origin, date.formatted(date: .abbreviated, time: .shortened)) } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(row.name).fontWeight(.semibold)
                        Text(origin).font(.footnote).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Text(date, style: .time).font(.footnote).foregroundStyle(.secondary)
                    Image(systemName: row.icon).foregroundStyle(.secondary)
                }.frame(minHeight: 44).contentShape(Rectangle())
            }
            Divider()
        }
    }

    @ViewBuilder func channels(_ r: Summary) -> some View {
        let sum = r.channels.reduce(0) { $0 + $1.value }
        let total = r.visits ?? 0
        let matches = sum == total && total > 0
        if matches {
            Chart(Array(r.channels.enumerated()), id: \.offset) { index, channel in
                SectorMark(angle: .value("Visits", channel.value), innerRadius: .ratio(0.72),
                           angularInset: 1).foregroundStyle(palette[index % palette.count])
                    .accessibilityLabel(channel.title)
                    .accessibilityValue("\(countText(channel.value)) visits")
            }.frame(height: 202).accessibilityLabel("Visits by channel")
                .overlay {
                    VStack {
                        Text(countText(total)).font(.title.bold()).monospacedDigit()
                        Text("visits").font(.subheadline).foregroundStyle(.secondary)
                    }.frame(maxWidth: 125).minimumScaleFactor(0.65)
                }.padding(.vertical, 8)
        } else {
            metric("Visits", r.visits)
            if total > 0 { Text("Incomplete breakdown").font(.footnote).foregroundStyle(.secondary) }
        }
        Text("Visit sources").font(.title3.bold())
        if r.channels.isEmpty { Text("No channels available").foregroundStyle(.secondary) }
        ForEach(Array(r.channels.enumerated()), id: \.offset) { i, channel in
            let share = total > 0 && sum <= total ? percent(100 * Double(channel.value) / Double(total)) : "—"
            Button { panel = .detail(channel.title, interval + " • " + share, countText(channel.value) + " visits") } label: {
                HStack {
                    Circle().fill(palette[i % palette.count]).frame(width: 11,height: 11)
                    Text(channel.title).lineLimit(2)
                    Spacer(minLength: 4)
                    Text(countText(channel.value)).fontWeight(.semibold)
                    Text(share).foregroundStyle(.secondary).frame(minWidth: 56, alignment: .trailing)
                    Image(systemName:"chevron.right").font(.caption)
                }.font(.subheadline).monospacedDigit().frame(minHeight: 44).contentShape(Rectangle())
            }
            Divider()
        }
    }

    @ViewBuilder var reportCatalog: some View {
        let search = reportQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        let groups = (data.catalog ?? []).compactMap { group -> CatalogGroup? in
            if search.isEmpty || group.title.localizedStandardContains(search) { return group }
            let matches = group.items.filter { $0.title.localizedStandardContains(search) }
            return matches.isEmpty ? nil : CatalogGroup(id: group.id, title: group.title,
                                                       canOpen: group.canOpen, items: matches)
        }
        HStack {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            TextField("Search reports and categories", text: $reportQuery)
                .autocorrectionDisabled().submitLabel(.search)
            if !reportQuery.isEmpty {
                Button { reportQuery = "" } label: {
                    Image(systemName: "xmark.circle.fill").frame(width: 44, height: 44)
                }.accessibilityLabel("Clear report search")
            }
        }.padding(.horizontal, 12).frame(minHeight: 48)
            .background(muted, in: RoundedRectangle(cornerRadius: 14))
        if data.catalogBusy == true {
            ProgressView("Loading reports…")
        } else if data.catalogError == true || data.catalog?.isEmpty == true {
            command(data.catalogError == true ? "Couldn’t load reports. Retry" : "No reports available. Retry",
                    "arrow.clockwise") { model.action("retryCatalog") }
        } else if groups.isEmpty && !search.isEmpty {
            Text("No matching reports").foregroundStyle(.secondary)
        }
        ForEach(groups) { group in
            DisclosureGroup(isExpanded: Binding(get: {
                search.isEmpty ? expanded.contains(group.id) : !expanded.contains(group.id)
            }, set: { open in
                if open == search.isEmpty { expanded.insert(group.id) } else { expanded.remove(group.id) }
            })) {
                if group.canOpen {
                    command("Category overview", "square.grid.2x2") { model.action("report", group.id) }
                }
                ForEach(group.items) { item in
                    Divider()
                    command(item.title, "chart.bar") { model.action("report", item.id) }
                }
            } label: {
                HStack {
                    Text(group.title).font(.headline)
                    Spacer()
                    Text(String(group.items.count)).foregroundStyle(.secondary).monospacedDigit()
                }.frame(minHeight: 44).contentShape(Rectangle())
            }.padding(.horizontal, 14).padding(.vertical, 4)
                .background(muted, in: RoundedRectangle(cornerRadius: 16))
        }
        .onChange(of: search) { _, _ in expanded.removeAll() }
        command("Visitors in real time", "antenna.radiowaves.left.and.right") { model.action("realTime") }
        command("Visitor log", "person.2") { model.action("visits") }
        Divider()
        Text("Channels · " + interval).font(.headline).accessibilityAddTraits(.isHeader)
    }

    func command(_ title: String, _ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Image(systemName: icon).frame(width: 30).foregroundStyle(accent)
                Text(title)
                Spacer()
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
            }.frame(minHeight: 46).contentShape(Rectangle())
        }
    }

    @ViewBuilder var more: some View {
        Text("Dashboard preferences").font(.headline).accessibilityAddTraits(.isHeader)
        LabeledContent("Live refresh interval") {
            Picker("Live refresh interval", selection: Binding(get: { data.seconds }, set: {
                model.action("seconds", String($0))
            })) {
                ForEach(refreshSeconds, id: \.self) { value in
                    Text("\(value) seconds").tag(value)
                }
            }.pickerStyle(.menu).labelsHidden().accessibilityLabel("Live refresh interval").frame(minHeight: 44)
        }
        Text("Live refreshes while you view it. Short intervals use more data and battery.")
            .font(.footnote).foregroundStyle(.secondary)
        Divider()
        LabeledContent("Start screen") {
            Picker("Start screen", selection: Binding(get: { data.start }, set: {
                model.action("start", $0)
            })) {
                ForEach(screens.indices, id: \.self) { index in
                    Text(screenLabels[index]).tag(screens[index])
                }
            }.pickerStyle(.menu).labelsHidden().accessibilityLabel("Start screen").frame(minHeight: 44)
        }
        Text("Applies next time the dashboard opens after site selection.")
            .font(.footnote).foregroundStyle(.secondary)
        Divider()
        command("Visitor log", "list.bullet.rectangle") { model.action("visits") }
        Divider()
        command("Account and server", "person.crop.circle") { model.action("accounts") }
        Divider()
        Menu { siteOptions } label: {
            LabeledContent("Sites", value: data.name).frame(minHeight: 44).contentShape(Rectangle())
        }
        Divider()
        command("Widgets", "square.grid.2x2") { panel = .widgets }
        Divider()
        LabeledContent("Appearance") {
            Picker("Appearance", selection: $appearance) {
                Text("System").tag(0)
                Text("Light").tag(1)
                Text("Dark").tag(2)
            }.pickerStyle(.menu).labelsHidden().accessibilityLabel("Appearance").frame(minHeight: 44)
        }
        Divider()
        command("Browse reports", "chart.bar.doc.horizontal") { tab = 2 }
        Divider()
        command("Settings", "gearshape") { model.action("settings") }
    }

    @ViewBuilder func sheet(_ item: Panel) -> some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    switch item {
                    case .widgets:
                        Text("Add Live or Last Visits to your Home Screen. Touch and hold a widget and choose Edit Widget to select a site. Each Last Visits widget has its own date range.")
                        Text("Open the site in the app to refresh its data. iOS schedules widget updates.").foregroundStyle(.secondary)
                    case .pages: pages(data.report?.pages ?? [])
                    case .visits: visits(data.activity?.rows ?? [])
                    case .cities:
                        let groups = Dictionary(grouping: data.activity?.rows ?? [], by: \.name)
                        Text("Last 5 min • recorded visits").font(.footnote).foregroundStyle(.secondary)
                        if groups.isEmpty { Text("No locations available") }
                        ForEach(groups.keys.sorted { groups[$0]!.count > groups[$1]!.count }, id: \.self) { name in
                            HStack { Text(name); Spacer(); Text(countText(groups[name]?.count)).bold() }.frame(minHeight: 44)
                            Divider()
                        }
                    case .detail(_, let description, let value):
                        Text(description).foregroundStyle(.secondary)
                        Text(value).font(.title.bold()).monospacedDigit()
                    }
                }.frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 22)
                    .padding(.vertical).buttonStyle(.plain)
            }
            .navigationTitle(item.title).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { panel = nil }.accessibilityLabel("Close \(item.title)")
                }
            }
            .accessibilityAction(.escape) { panel = nil }
        }
        .presentationDetents([.medium,.large])
    }
}

@available(iOS 17.0, *)
private struct Evolution: View {
    let values: [Int]
    let end: Date
    let period: String
    @State private var selected: Int?
    private func day(_ index: Int) -> Date {
        Calendar.current.date(byAdding: .day, value: index + 1 - values.count - (period == "yesterday" ? 1 : 0), to: end) ?? end
    }
    var body: some View {
        let low = Double(values.min() ?? 0)
        let high = Double(values.max() ?? 0)
        let extra = max(0.5,(high - low) * 0.1)
        VStack(alignment: .leading, spacing: 5) {
            if let selected, values.indices.contains(selected) {
                Text("\(day(selected).formatted(date: .abbreviated, time: .omitted)) · \(countText(values[selected])) visitors")
                    .font(.footnote.bold()).monospacedDigit()
            } else if period == "today" || period == "yesterday" {
                Text("Daily trend • 7 days").font(.caption).foregroundStyle(.secondary)
            }
            Chart(values.indices, id: \.self) { i in
                LineMark(x: .value("Day",i), y: .value("Visitors",Double(values[i])))
                    .foregroundStyle(orangeLine).lineStyle(StrokeStyle(lineWidth: 2.6, lineJoin: .round))
                    .interpolationMethod(.monotone)
                    .accessibilityLabel(day(i).formatted(date: .abbreviated, time: .omitted))
                    .accessibilityValue("\(countText(values[i])) unique visitors")
            }
            .chartXScale(domain: 0...(values.count - 1)).chartYScale(domain: (low-extra)...(high+extra))
            .chartXAxis(.hidden)
            .chartYAxis { AxisMarks(values: .automatic(desiredCount: 4)) { AxisGridLine(stroke: StrokeStyle(dash: [3,4])) } }
            .accessibilityLabel("Daily unique visitors, \(values.count) days")
            .chartXSelection(value: $selected)
            .frame(height: 121)
            HStack {
                ForEach(0..<7,id: \.self) { tick in
                    let index = tick * (values.count - 1) / 6
                    if tick > 0 { Spacer(minLength: 0) }
                    Text(day(index), format: tick == 6 ? .dateTime.day().month(.abbreviated) : .dateTime.day())
                }
            }.font(.caption2).foregroundStyle(.secondary).accessibilityHidden(true)
        }
    }
}

private struct World: View {
    let rows: [Recent]
    // Natural Earth dot coordinates from the public domain land polygons.
    static let land: [CGPoint] = "M78 5h.02M82 5h.02M94 5h.02M98 5h.02M106 5h.02M110 5h.02M114 5h.02M118 5h.02M122 5h.02M126 5h.02M130 5h.02M134 5h.02M138 5h.02M142 5h.02M146 5h.02M150 5h.02M154 5h.02M158 5h.02M194 5h.02M202 5h.02M58 9h.02M126 9h.02M130 9h.02M134 9h.02M138 9h.02M142 9h.02M146 9h.02M150 9h.02M154 9h.02M234 9h.02M266 9h.02M270 9h.02M274 9h.02M278 9h.02M282 9h.02M286 9h.02M18 13h.02M22 13h.02M26 13h.02M30 13h.02M70 13h.02M74 13h.02M86 13h.02M94 13h.02M98 13h.02M102 13h.02M106 13h.02M110 13h.02M126 13h.02M130 13h.02M134 13h.02M138 13h.02M142 13h.02M146 13h.02M150 13h.02M206 13h.02M250 13h.02M254 13h.02M258 13h.02M262 13h.02M266 13h.02M270 13h.02M274 13h.02M278 13h.02M282 13h.02M286 13h.02M290 13h.02M294 13h.02M298 13h.02M302 13h.02M306 13h.02M310 13h.02M314 13h.02M318 13h.02M322 13h.02M326 13h.02M330 13h.02M334 13h.02M338 13h.02M2 17h.02M6 17h.02M14 17h.02M18 17h.02M22 17h.02M26 17h.02M30 17h.02M34 17h.02M38 17h.02M42 17h.02M46 17h.02M50 17h.02M54 17h.02M58 17h.02M62 17h.02M66 17h.02M70 17h.02M74 17h.02M78 17h.02M82 17h.02M86 17h.02M90 17h.02M94 17h.02M106 17h.02M110 17h.02M114 17h.02M126 17h.02M130 17h.02M134 17h.02M138 17h.02M142 17h.02M194 17h.02M198 17h.02M202 17h.02M206 17h.02M210 17h.02M218 17h.02M226 17h.02M230 17h.02M234 17h.02M238 17h.02M242 17h.02M246 17h.02M250 17h.02M254 17h.02M258 17h.02M262 17h.02M266 17h.02M270 17h.02M274 17h.02M278 17h.02M282 17h.02M286 17h.02M290 17h.02M294 17h.02M298 17h.02M302 17h.02M306 17h.02M310 17h.02M314 17h.02M318 17h.02M322 17h.02M326 17h.02M330 17h.02M334 17h.02M338 17h.02M342 17h.02M346 17h.02M350 17h.02M354 17h.02M358 17h.02M18 21h.02M22 21h.02M26 21h.02M30 21h.02M34 21h.02M38 21h.02M42 21h.02M46 21h.02M50 21h.02M54 21h.02M58 21h.02M62 21h.02M66 21h.02M70 21h.02M74 21h.02M78 21h.02M82 21h.02M86 21h.02M110 21h.02M130 21h.02M134 21h.02M186 21h.02M190 21h.02M194 21h.02M202 21h.02M206 21h.02M210 21h.02M214 21h.02M218 21h.02M222 21h.02M226 21h.02M230 21h.02M234 21h.02M238 21h.02M242 21h.02M246 21h.02M250 21h.02M254 21h.02M258 21h.02M262 21h.02M266 21h.02M270 21h.02M274 21h.02M278 21h.02M282 21h.02M286 21h.02M290 21h.02M294 21h.02M298 21h.02M302 21h.02M306 21h.02M310 21h.02M314 21h.02M318 21h.02M322 21h.02M326 21h.02M330 21h.02M334 21h.02M338 21h.02M342 21h.02M346 21h.02M350 21h.02M354 21h.02M358 21h.02M22 25h.02M42 25h.02M46 25h.02M50 25h.02M54 25h.02M58 25h.02M62 25h.02M66 25h.02M70 25h.02M74 25h.02M78 25h.02M82 25h.02M102 25h.02M106 25h.02M110 25h.02M114 25h.02M186 25h.02M194 25h.02M206 25h.02M210 25h.02M214 25h.02M218 25h.02M222 25h.02M226 25h.02M230 25h.02M234 25h.02M238 25h.02M242 25h.02M246 25h.02M250 25h.02M254 25h.02M258 25h.02M262 25h.02M266 25h.02M270 25h.02M274 25h.02M278 25h.02M282 25h.02M286 25h.02M290 25h.02M294 25h.02M298 25h.02M302 25h.02M306 25h.02M310 25h.02M314 25h.02M318 25h.02M50 29h.02M54 29h.02M58 29h.02M62 29h.02M66 29h.02M70 29h.02M74 29h.02M78 29h.02M82 29h.02M86 29h.02M90 29h.02M94 29h.02M102 29h.02M106 29h.02M110 29h.02M114 29h.02M118 29h.02M202 29h.02M206 29h.02M210 29h.02M214 29h.02M218 29h.02M222 29h.02M226 29h.02M230 29h.02M234 29h.02M238 29h.02M242 29h.02M246 29h.02M250 29h.02M254 29h.02M258 29h.02M262 29h.02M266 29h.02M270 29h.02M274 29h.02M278 29h.02M282 29h.02M286 29h.02M290 29h.02M294 29h.02M298 29h.02M302 29h.02M306 29h.02M310 29h.02M314 29h.02M338 29h.02M54 33h.02M58 33h.02M62 33h.02M66 33h.02M70 33h.02M74 33h.02M78 33h.02M82 33h.02M86 33h.02M90 33h.02M94 33h.02M98 33h.02M102 33h.02M106 33h.02M110 33h.02M114 33h.02M118 33h.02M178 33h.02M182 33h.02M186 33h.02M190 33h.02M194 33h.02M198 33h.02M202 33h.02M206 33h.02M210 33h.02M214 33h.02M218 33h.02M222 33h.02M226 33h.02M230 33h.02M234 33h.02M238 33h.02M242 33h.02M246 33h.02M250 33h.02M254 33h.02M258 33h.02M262 33h.02M266 33h.02M270 33h.02M274 33h.02M278 33h.02M282 33h.02M286 33h.02M290 33h.02M294 33h.02M298 33h.02M302 33h.02M306 33h.02M310 33h.02M314 33h.02M318 33h.02M322 33h.02M58 37h.02M62 37h.02M66 37h.02M70 37h.02M74 37h.02M78 37h.02M82 37h.02M86 37h.02M90 37h.02M94 37h.02M98 37h.02M102 37h.02M106 37h.02M110 37h.02M114 37h.02M126 37h.02M178 37h.02M182 37h.02M186 37h.02M190 37h.02M194 37h.02M198 37h.02M202 37h.02M206 37h.02M210 37h.02M214 37h.02M222 37h.02M226 37h.02M230 37h.02M234 37h.02M238 37h.02M242 37h.02M246 37h.02M250 37h.02M254 37h.02M258 37h.02M262 37h.02M266 37h.02M270 37h.02M274 37h.02M278 37h.02M282 37h.02M286 37h.02M290 37h.02M294 37h.02M298 37h.02M302 37h.02M306 37h.02M310 37h.02M314 37h.02M322 37h.02M58 41h.02M62 41h.02M66 41h.02M70 41h.02M74 41h.02M78 41h.02M82 41h.02M86 41h.02M90 41h.02M94 41h.02M98 41h.02M102 41h.02M106 41h.02M174 41h.02M178 41h.02M182 41h.02M190 41h.02M198 41h.02M202 41h.02M206 41h.02M222 41h.02M226 41h.02M230 41h.02M234 41h.02M238 41h.02M242 41h.02M246 41h.02M250 41h.02M254 41h.02M258 41h.02M262 41h.02M266 41h.02M270 41h.02M274 41h.02M278 41h.02M282 41h.02M286 41h.02M290 41h.02M294 41h.02M298 41h.02M302 41h.02M306 41h.02M310 41h.02M322 41h.02M58 45h.02M62 45h.02M66 45h.02M70 45h.02M74 45h.02M78 45h.02M82 45h.02M86 45h.02M90 45h.02M94 45h.02M98 45h.02M102 45h.02M170 45h.02M174 45h.02M178 45h.02M202 45h.02M206 45h.02M210 45h.02M214 45h.02M218 45h.02M222 45h.02M226 45h.02M230 45h.02M234 45h.02M238 45h.02M242 45h.02M246 45h.02M250 45h.02M254 45h.02M258 45h.02M262 45h.02M266 45h.02M270 45h.02M274 45h.02M278 45h.02M282 45h.02M286 45h.02M290 45h.02M294 45h.02M298 45h.02M306 45h.02M58 49h.02M62 49h.02M66 49h.02M70 49h.02M74 49h.02M78 49h.02M82 49h.02M86 49h.02M90 49h.02M94 49h.02M98 49h.02M102 49h.02M178 49h.02M182 49h.02M186 49h.02M218 49h.02M222 49h.02M226 49h.02M230 49h.02M234 49h.02M238 49h.02M242 49h.02M246 49h.02M250 49h.02M254 49h.02M258 49h.02M262 49h.02M266 49h.02M270 49h.02M274 49h.02M278 49h.02M282 49h.02M286 49h.02M290 49h.02M294 49h.02M298 49h.02M306 49h.02M314 49h.02M318 49h.02M66 53h.02M70 53h.02M74 53h.02M78 53h.02M82 53h.02M86 53h.02M90 53h.02M94 53h.02M170 53h.02M174 53h.02M178 53h.02M182 53h.02M186 53h.02M190 53h.02M194 53h.02M202 53h.02M214 53h.02M218 53h.02M222 53h.02M226 53h.02M230 53h.02M234 53h.02M238 53h.02M242 53h.02M246 53h.02M250 53h.02M254 53h.02M258 53h.02M262 53h.02M266 53h.02M270 53h.02M274 53h.02M278 53h.02M282 53h.02M286 53h.02M290 53h.02M294 53h.02M298 53h.02M310 53h.02M66 57h.02M70 57h.02M74 57h.02M78 57h.02M98 57h.02M170 57h.02M174 57h.02M178 57h.02M182 57h.02M186 57h.02M190 57h.02M194 57h.02M198 57h.02M202 57h.02M206 57h.02M210 57h.02M218 57h.02M222 57h.02M226 57h.02M234 57h.02M238 57h.02M242 57h.02M246 57h.02M250 57h.02M254 57h.02M258 57h.02M262 57h.02M266 57h.02M270 57h.02M274 57h.02M278 57h.02M282 57h.02M286 57h.02M290 57h.02M294 57h.02M298 57h.02M74 61h.02M78 61h.02M166 61h.02M170 61h.02M174 61h.02M178 61h.02M182 61h.02M186 61h.02M190 61h.02M194 61h.02M198 61h.02M202 61h.02M206 61h.02M210 61h.02M214 61h.02M218 61h.02M222 61h.02M226 61h.02M230 61h.02M234 61h.02M250 61h.02M254 61h.02M258 61h.02M262 61h.02M266 61h.02M270 61h.02M274 61h.02M278 61h.02M282 61h.02M286 61h.02M290 61h.02M294 61h.02M74 65h.02M78 65h.02M82 65h.02M90 65h.02M102 65h.02M166 65h.02M170 65h.02M174 65h.02M178 65h.02M182 65h.02M186 65h.02M190 65h.02M194 65h.02M198 65h.02M202 65h.02M206 65h.02M210 65h.02M214 65h.02M222 65h.02M226 65h.02M230 65h.02M234 65h.02M254 65h.02M258 65h.02M262 65h.02M274 65h.02M278 65h.02M282 65h.02M82 69h.02M86 69h.02M90 69h.02M166 69h.02M170 69h.02M174 69h.02M178 69h.02M182 69h.02M186 69h.02M190 69h.02M194 69h.02M198 69h.02M202 69h.02M206 69h.02M210 69h.02M214 69h.02M218 69h.02M222 69h.02M226 69h.02M230 69h.02M254 69h.02M258 69h.02M274 69h.02M278 69h.02M282 69h.02M286 69h.02M94 73h.02M166 73h.02M170 73h.02M174 73h.02M178 73h.02M182 73h.02M186 73h.02M190 73h.02M194 73h.02M198 73h.02M202 73h.02M206 73h.02M210 73h.02M214 73h.02M218 73h.02M222 73h.02M254 73h.02M258 73h.02M278 73h.02M282 73h.02M286 73h.02M98 77h.02M106 77h.02M110 77h.02M114 77h.02M118 77h.02M166 77h.02M170 77h.02M174 77h.02M178 77h.02M182 77h.02M186 77h.02M190 77h.02M194 77h.02M198 77h.02M202 77h.02M206 77h.02M210 77h.02M214 77h.02M218 77h.02M222 77h.02M226 77h.02M278 77h.02M102 81h.02M106 81h.02M110 81h.02M114 81h.02M118 81h.02M122 81h.02M126 81h.02M170 81h.02M186 81h.02M190 81h.02M194 81h.02M198 81h.02M202 81h.02M206 81h.02M210 81h.02M214 81h.02M218 81h.02M222 81h.02M226 81h.02M282 81h.02M294 81h.02M102 85h.02M106 85h.02M110 85h.02M114 85h.02M118 85h.02M122 85h.02M126 85h.02M190 85h.02M194 85h.02M198 85h.02M202 85h.02M206 85h.02M210 85h.02M214 85h.02M218 85h.02M222 85h.02M278 85h.02M290 85h.02M294 85h.02M102 89h.02M106 89h.02M110 89h.02M114 89h.02M118 89h.02M122 89h.02M126 89h.02M130 89h.02M134 89h.02M190 89h.02M194 89h.02M198 89h.02M202 89h.02M206 89h.02M210 89h.02M214 89h.02M218 89h.02M282 89h.02M290 89h.02M294 89h.02M298 89h.02M318 89h.02M330 89h.02M102 93h.02M106 93h.02M110 93h.02M114 93h.02M118 93h.02M122 93h.02M126 93h.02M130 93h.02M134 93h.02M138 93h.02M142 93h.02M194 93h.02M198 93h.02M202 93h.02M206 93h.02M210 93h.02M214 93h.02M218 93h.02M286 93h.02M290 93h.02M318 93h.02M322 93h.02M326 93h.02M102 97h.02M106 97h.02M110 97h.02M114 97h.02M118 97h.02M122 97h.02M126 97h.02M130 97h.02M134 97h.02M138 97h.02M142 97h.02M194 97h.02M198 97h.02M202 97h.02M206 97h.02M210 97h.02M214 97h.02M218 97h.02M106 101h.02M110 101h.02M114 101h.02M118 101h.02M122 101h.02M126 101h.02M130 101h.02M134 101h.02M138 101h.02M194 101h.02M198 101h.02M202 101h.02M206 101h.02M210 101h.02M214 101h.02M218 101h.02M306 101h.02M310 101h.02M314 101h.02M322 101h.02M110 105h.02M114 105h.02M118 105h.02M122 105h.02M126 105h.02M130 105h.02M134 105h.02M138 105h.02M194 105h.02M198 105h.02M202 105h.02M206 105h.02M210 105h.02M214 105h.02M226 105h.02M302 105h.02M306 105h.02M310 105h.02M314 105h.02M318 105h.02M322 105h.02M110 109h.02M114 109h.02M118 109h.02M122 109h.02M126 109h.02M130 109h.02M134 109h.02M194 109h.02M198 109h.02M202 109h.02M206 109h.02M210 109h.02M214 109h.02M226 109h.02M294 109h.02M298 109h.02M302 109h.02M306 109h.02M310 109h.02M314 109h.02M318 109h.02M322 109h.02M326 109h.02M346 109h.02M110 113h.02M114 113h.02M118 113h.02M122 113h.02M126 113h.02M130 113h.02M194 113h.02M198 113h.02M202 113h.02M206 113h.02M210 113h.02M294 113h.02M298 113h.02M302 113h.02M306 113h.02M310 113h.02M314 113h.02M318 113h.02M322 113h.02M326 113h.02M330 113h.02M110 117h.02M114 117h.02M118 117h.02M122 117h.02M126 117h.02M198 117h.02M202 117h.02M206 117h.02M298 117h.02M302 117h.02M306 117h.02M310 117h.02M314 117h.02M318 117h.02M322 117h.02M326 117h.02M330 117h.02M110 121h.02M114 121h.02M118 121h.02M122 121h.02M198 121h.02M202 121h.02M298 121h.02M302 121h.02M314 121h.02M318 121h.02M322 121h.02M326 121h.02M330 121h.02M106 125h.02M110 125h.02M114 125h.02M118 125h.02M322 125h.02M326 125h.02M354 125h.02M106 129h.02M110 129h.02M326 129h.02M354 129h.02M106 133h.02M110 133h.02M346 133h.02M350 133h.02M106 137h.02M110 137h.02M106 141h.02M110 141h.02".split(separator: "M").compactMap { token in
        let pair = token.split(separator: "h")[0].split(separator: " ")
        guard pair.count == 2, let x = Double(pair[0]), let y = Double(pair[1]) else { return nil }
        return CGPoint(x:x,y:y)
    }
    var body: some View {
        Canvas { context, size in
            let scale = size.width / 360
            for dot in Self.land {
                let rect = CGRect(x: dot.x * scale - 1.2,y: dot.y * scale - 1.2,width: 2.4,height: 2.4)
                context.fill(Path(ellipseIn:rect),with:.color(teal.opacity(0.6)))
            }
            for row in rows {
                guard let lat = row.latitude, let lon = row.longitude, abs(lat) <= 90, abs(lon) <= 180 else { continue }
                let center = CGPoint(x: (lon + 179) * scale, y: (5 + (78 - lat) * 4 / 3.85) * scale)
                context.fill(Path(ellipseIn:CGRect(x:center.x-4,y:center.y-4,width:8,height:8)),with:.color(orangeLine))
            }
        }.overlay(alignment: .bottomTrailing) {
            Label("Cities",systemImage:"list.bullet").font(.caption.bold()).padding(7)
                .background(Color(uiColor: .systemBackground), in: Capsule())
        }
    }
}
