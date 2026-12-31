import Foundation
import ActivityKit
import AppIntents
import UserNotifications

/// The interface language, chosen in the app. The widgets run in another process and receive it in their state.
enum Interface {
    static var english: Bool {
        get { UserDefaults.standard.bool(forKey: "notehub.english") }
        set { UserDefaults.standard.set(newValue, forKey: "notehub.english") }
    }
    static func text(_ spanish: String, _ english: String, inEnglish: Bool? = nil) -> String { (inEnglish ?? Self.english) ? english : spanish }
}

struct ReminderItem: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var kind: String
    var due: Double
    var checklist: [ReminderTask]
    var end: Double? = nil
    /// When to notify, if it is before `due`.
    var notify: Double? = nil
}
struct ReminderTask: Codable, Hashable, Identifiable { var id: String; var text: String; var done: Bool }
struct ReminderAction: Codable { var id = UUID().uuidString; var targetId: String; var kind: String; var itemId: String?; var done: Bool?; var at: Double? = nil }
struct ReminderAttributes: ActivityAttributes {
    // `checklist` holds only the tasks still shown; `completed` counts the ones already hidden.
    struct ContentState: Codable, Hashable { var title: String; var checklist: [ReminderTask]; var kind: String? = nil; var targetId: String? = nil; var due: Double? = nil; var end: Double? = nil; var completed: Int? = nil; var english: Bool? = nil }
    var id: String
}

@MainActor enum ReminderStore {
    static var canCreateActivity: () -> Bool = { false }
    // The app supplies a background execution lease; the widget extension never uses UIApplication.
    static var beginActivityUpdate: () -> (() -> Void) = { {} }
    private static var activityUpdateTask: Task<Void, Never>?
    private static func scheduleActivityUpdate() {
        if activityUpdateTask != nil { refreshAgain = true; return }
        let finish = beginActivityUpdate()
        activityUpdateTask = Task { @MainActor in
            defer { activityUpdateTask = nil; finish() }
            await updateActivities()
        }
    }
    static var items: [ReminderItem] {
        get { decode("reminders", as: [ReminderItem].self) ?? [] }
        set { encode(newValue, key: "reminders") }
    }
    static var actions: [ReminderAction] {
        get { decode("actions", as: [ReminderAction].self) ?? [] }
        set { encode(newValue, key: "actions") }
    }
    static func decode<T: Decodable>(_ key: String, as: T.Type) -> T? {
        guard let data = UserDefaults.standard.data(forKey: "notehub.\(key)") else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }
    static func encode<T: Encodable>(_ value: T, key: String) { if let data = try? JSONEncoder().encode(value) { UserDefaults.standard.set(data, forKey: "notehub.\(key)") } }
    static func change(id: String, itemId: String? = nil, delete: Bool = false, done: Bool? = nil, waitForActivity: Bool = true) async {
        var current = items
        guard let index = current.firstIndex(where: { $0.id == id }) else { return }
        if delete {
            actions.append(ReminderAction(targetId: id, kind: "delete"))
            current.remove(at: index)
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id])
            UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [id])
        } else if let itemId, let task = current[index].checklist.firstIndex(where: { $0.id == itemId }) {
            let nextDone = done ?? !current[index].checklist[task].done
            guard current[index].checklist[task].done != nextDone else { return }
            current[index].checklist[task].done = nextDone
            actions.append(ReminderAction(targetId: id, kind: "check", itemId: itemId, done: current[index].checklist[task].done))
            var recent = completedAt.filter { Date().timeIntervalSince1970 - $0.value < 60 }
            recent["\(id)|\(itemId)"] = nextDone ? Date().timeIntervalSince1970 : nil
            completedAt = recent
            if nextDone { hideCompletedLater() }
        }
        items = current
        // Tell the app right away so it shows the same ticks as the widget.
        NotificationCenter.default.post(name: actionsChanged, object: nil)
        if waitForActivity { await updateActivities() }
        else { scheduleActivityUpdate() }
    }
    static let actionsChanged = Notification.Name("NoteHubActionsChanged")
    // A task ticked on the widget stays visible this long so a mistaken tap can be undone; then it
    // leaves the widget to make room for the pending ones.
    static let completionGrace: Double = 1
    static var completedAt: [String: Double] {
        get { decode("completedAt", as: [String: Double].self) ?? [:] }
        set { encode(newValue, key: "completedAt") }
    }
    private static func hideCompletedLater() {
        let finish = beginActivityUpdate()
        Task { @MainActor in
            defer { finish() }
            try? await Task.sleep(nanoseconds: UInt64((completionGrace + 0.1) * 1_000_000_000))
            await updateActivities()
        }
    }
    static func shownTasks(of item: ReminderItem, now: Double) -> [ReminderTask] {
        let recent = completedAt
        return item.checklist.filter { !$0.done || recent["\(item.id)|\($0.id)"].map { now - $0 < completionGrace } == true }
    }
    /// A tap on the widget opens that event or reminder, like a tap on its notification.
    nonisolated static func link(to id: String) -> URL? {
        var parts = URLComponents()
        parts.scheme = "notehub"
        parts.host = "open"
        parts.queryItems = [URLQueryItem(name: "id", value: id)]
        return parts.url
    }
    nonisolated static func linkedItem(_ url: URL) -> String? {
        guard url.scheme == "notehub", url.host == "open" else { return nil }
        return URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "id" }?.value
    }
    struct NavigationRequest: Codable { var id = UUID().uuidString; var targetId: String }
    static var navigationRequest: NavigationRequest? {
        get { decode("notificationNavigation", as: NavigationRequest.self) }
        set { encode(newValue, key: "notificationNavigation") }
    }
    /// The advance notices handed to iOS, by item, so one already given is not repeated when the event starts.
    static var advanceNotices: [String: Double] {
        get { decode("advanceNotices", as: [String: Double].self) ?? [:] }
        set { encode(newValue, key: "advanceNotices") }
    }
    /// An event created too late for its advance notice still gives one at the start.
    static func noticeTime(for item: ReminderItem, now: Double) -> Double? {
        guard item.due > now else { return nil }
        guard let notify = item.notify, notify < item.due else { return item.due }
        if notify > now { return notify }
        return advanceNotices[item.id] == notify ? nil : item.due
    }
    /// The next notices to schedule, soonest first. iOS keeps at most 64.
    static func planNotices(now: Double) -> [(item: ReminderItem, at: Double)] {
        let plan = items.compactMap { item in noticeTime(for: item, now: now).map { (item: item, at: $0) } }.sorted { $0.at < $1.at }.prefix(60)
        var notices = advanceNotices.filter { entry in items.contains { $0.id == entry.key && $0.notify == entry.value } && entry.value <= now }
        for entry in plan where entry.at < entry.item.due { notices[entry.item.id] = entry.at }
        advanceNotices = notices
        return Array(plan)
    }
    nonisolated static func startText(_ due: Double, from notice: Double) -> String {
        let start = Date(timeIntervalSince1970: due), formatter = DateFormatter()
        formatter.locale = Locale(identifier: Interface.text("es_ES", "en_GB"))
        formatter.dateFormat = "HH:mm"
        let today = Calendar.current.isDate(start, inSameDayAs: Date(timeIntervalSince1970: notice))
        return "\(today ? Interface.text("Hoy", "Today") : Interface.text("Mañana", "Tomorrow")), \(formatter.string(from: start))"
    }
    nonisolated static func notificationContent(for item: ReminderItem, at notice: Double? = nil) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        // iOS does not show a notice with neither title nor body.
        let title = item.title.trimmingCharacters(in: .whitespacesAndNewlines)
        content.title = title.isEmpty ? (item.kind == "event" ? Interface.text("Evento", "Event") : Interface.text("Recordatorio", "Reminder")) : item.title
        content.sound = .default
        content.userInfo = ["targetId": item.id, "due": item.due]
        if item.kind == "event" {
            content.body = item.checklist.filter { !$0.done }.prefix(3).map(\.text).joined(separator: " · ")
            if content.body.isEmpty { content.body = Interface.text("Tu evento empieza ahora", "Your event starts now") }
            if let notice, notice < item.due { content.subtitle = startText(item.due, from: notice); if item.checklist.allSatisfy(\.done) { content.body = "" } }
            content.categoryIdentifier = item.id
        } else {
            content.categoryIdentifier = "notehub-reminder"
        }
        return content
    }
    struct Presentation: Codable { var targetId: String; var due: Double; var activityId: String }
    // Events and reminders live in separate activities: iOS can start a scheduled reminder on top of an
    // ongoing event without the app running, and swiping the reminder away leaves the event underneath.
    enum Slot: String, CaseIterable { case event = "notehub-event", reminder = "notehub-reminder" }
    static var dismissed: [String: Double] {
        get { decode("dismissedActivities", as: [String: Double].self) ?? [:] }
        set { encode(newValue, key: "dismissedActivities") }
    }
    static var presentations: [String: Presentation] {
        get { decode("activityPresentations", as: [String: Presentation].self) ?? [:] }
        set { encode(newValue, key: "activityPresentations") }
    }
    static var enabledAt: Double {
        get {
            if let value = decode("activitiesEnabledAt", as: Double.self) { return value }
            let value = Date().timeIntervalSince1970
            encode(value, key: "activitiesEnabledAt")
            return value
        }
        set { encode(newValue, key: "activitiesEnabledAt") }
    }
    // Only reminders that have become due since enabling the feature join the queue.
    // Dismissal is tied to the due date so moving an item to a new time enables it again.
    static func dueReminder(now: Double) -> ReminderItem? {
        let activatedAt = enabledAt
        return items.filter { $0.kind == "task" && dismissed[$0.id] != $0.due && $0.due <= now && $0.due >= activatedAt }
            .sorted { $0.due > $1.due }.first
    }
    static func ongoingEvent(now: Double) -> ReminderItem? {
        items.filter { $0.kind == "event" && dismissed[$0.id] != $0.due && $0.due <= now && ($0.end ?? $0.due) > now }
            .sorted { $0.due > $1.due }.first
    }
    // The item in front: a due reminder covers the ongoing event.
    static func visibleItem(now: Double) -> ReminderItem? { dueReminder(now: now) ?? ongoingEvent(now: now) }
    static func visibleItem(in slot: Slot, now: Double) -> ReminderItem? {
        slot == .event ? ongoingEvent(now: now) : dueReminder(now: now)
    }
    static func upcomingItem(in slot: Slot, now: Double) -> ReminderItem? {
        items.filter { $0.due > now && dismissed[$0.id] != $0.due &&
            (slot == .event ? $0.kind == "event" && ($0.end ?? $0.due) > $0.due : $0.kind == "task") }
            .sorted { $0.due < $1.due }.first
    }
    static func content(for item: ReminderItem, now: Double = Date().timeIntervalSince1970) -> ActivityContent<ReminderAttributes.ContentState> {
        let shown = shownTasks(of: item, now: now)
        // A higher score keeps the reminder above the event on the Lock Screen and in the Dynamic Island.
        return ActivityContent(state: .init(title: item.title, checklist: Array(shown.prefix(8)), kind: item.kind,
                                    targetId: item.id, due: item.due, end: item.end, completed: item.checklist.count - shown.count, english: Interface.english),
                        staleDate: item.end.map { Date(timeIntervalSince1970: $0) },
                        relevanceScore: item.kind == "event" ? 50 : 100)
    }
    static func dismiss(id: String, due: Double) async {
        dismissed[id] = due
        // A LiveActivityIntent can update the activities without opening the app.
        await syncActivities(allowCreation: true)
    }
    static func dismissNotification(id: String, due: Double) async {
        guard items.contains(where: { $0.id == id && $0.kind == "task" && $0.due == due }) else { return }
        dismissed[id] = due
        // Updating an existing activity also works during a background notification callback.
        await syncActivities(allowCreation: canCreateActivity())
    }
    /// Installing the app again, or updating it, moves it to another folder.
    static var installation = Bundle.main.bundleURL.path
    // An installation takes every activity down without the user asking for it. Those must come back,
    // so they are forgotten here before `reconcile` takes their absence for a dismissal.
    static func forgetActivitiesLostToInstall(live: Set<String>, now: Double) {
        let key = "notehub.installation", previous = UserDefaults.standard.string(forKey: key)
        guard previous != installation else { return }
        UserDefaults.standard.set(installation, forKey: key)
        presentations = presentations.filter { live.contains($0.value.activityId) }
        // Versions without this check noted those losses as dismissals: the ongoing event gets one more chance.
        if previous == nil {
            let ongoing = Set(items.filter { $0.kind == "event" && $0.due <= now && ($0.end ?? $0.due) > now }.map(\.id))
            dismissed = dismissed.filter { !ongoing.contains($0.key) }
        }
    }
    private static var syncing = false
    private static var refreshAgain = false
    private static var queuedCreation = false
    static func syncActivities(allowCreation: Bool = true, now: Double = Date().timeIntervalSince1970) async {
        if syncing { refreshAgain = true; queuedCreation = queuedCreation || allowCreation; return }
        syncing = true
        defer { syncing = false }
        var canCreate = allowCreation
        var now = now
        repeat {
            refreshAgain = false
            queuedCreation = false
            let all = Activity<ReminderAttributes>.activities
            forgetActivitiesLostToInstall(live: Set(all.map(\.id)), now: now)
            // Retire activities from earlier implementations (per-reminder and the single shared agenda).
            for activity in all where Slot(rawValue: activity.attributes.id) == nil {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
            for slot in Slot.allCases { await reconcile(slot, all: all, allowCreation: canCreate, now: now) }
            canCreate = canCreate || queuedCreation
            // A queued refresh (such as hiding a ticked task after its grace period) needs the current time.
            now = max(now, Date().timeIntervalSince1970)
        } while refreshAgain
    }
    private static func isLive(_ activity: Activity<ReminderAttributes>) -> Bool {
        activity.activityState != .dismissed && activity.activityState != .ended
    }
    private static func reconcile(_ slot: Slot, all: [Activity<ReminderAttributes>], allowCreation: Bool, now: Double) async {
        // A widget the user swiped away never comes back. iOS may drop it from the list while the app is
        // closed, so a started activity that has vanished counts as dismissed too.
        if let previous = presentations[slot.rawValue], !all.contains(where: { $0.id == previous.activityId && isLive($0) }) {
            if all.contains(where: { $0.id == previous.activityId && $0.activityState == .dismissed })
                || (!all.contains(where: { $0.id == previous.activityId }) && previous.due <= now) {
                dismissed[previous.targetId] = previous.due
            }
            presentations[slot.rawValue] = nil
        }
        let mine = all.filter { $0.attributes.id == slot.rawValue && isLive($0) }
        var current = mine.first { $0.id == presentations[slot.rawValue]?.activityId } ?? mine.first
        for extra in mine where extra.id != current?.id { await extra.end(nil, dismissalPolicy: .immediate) }
        let visible = visibleItem(in: slot, now: now)
        var next = visible
        if next == nil, #available(iOS 26.0, *) { next = upcomingItem(in: slot, now: now) }
        guard let item = next else {
            presentations[slot.rawValue] = nil
            if let current { await current.end(nil, dismissalPolicy: .immediate) }
            return
        }
        if #available(iOS 26.0, *), let scheduled = current, scheduled.activityState == .pending {
            // The scheduled date cannot be changed by an update: cancel and reschedule.
            if visible != nil || scheduled.content.state.targetId != item.id || scheduled.content.state.due != item.due {
                presentations[slot.rawValue] = nil
                await scheduled.end(nil, dismissalPolicy: .immediate)
                current = nil
            }
        } else if visible == nil, let active = current {
            presentations[slot.rawValue] = nil
            await active.end(nil, dismissalPolicy: .immediate)
            current = nil
        }
        let value = content(for: item, now: now)
        if let current {
            observeDismissal(of: current)
            await current.update(value)
            presentations[slot.rawValue] = .init(targetId: item.id, due: item.due, activityId: current.id)
        } else if allowCreation && ActivityAuthorizationInfo().areActivitiesEnabled {
            do {
                let activity: Activity<ReminderAttributes>
                if item.due > now {
                    guard #available(iOS 26.0, *) else { return }
                    activity = try Activity.request(attributes: .init(id: slot.rawValue), content: value, pushType: nil, style: .standard,
                        alertConfiguration: .init(title: "\(item.title)", body: "", sound: .default), start: Date(timeIntervalSince1970: item.due))
                } else {
                    activity = try Activity.request(attributes: .init(id: slot.rawValue), content: value, pushType: nil)
                }
                presentations[slot.rawValue] = .init(targetId: item.id, due: item.due, activityId: activity.id)
                observeDismissal(of: activity)
            } catch { NSLog("NoteHub: could not start %@ activity: %@", slot.rawValue, error.localizedDescription) }
        }
    }
    private static var observedActivityIds: Set<String> = []
    private static func observeDismissal(of activity: Activity<ReminderAttributes>) {
        guard observedActivityIds.insert(activity.id).inserted else { return }
        Task { @MainActor in
            defer { observedActivityIds.remove(activity.id) }
            for await state in activity.activityStateUpdates {
                if state == .dismissed || state == .ended {
                    if let entry = presentations.first(where: { $0.value.activityId == activity.id }) {
                        presentations[entry.key] = nil
                        if state == .dismissed {
                            dismissed[entry.value.targetId] = entry.value.due
                            await syncActivities(allowCreation: canCreateActivity())
                        }
                    }
                    break
                }
            }
        }
    }
    static func updateActivities() async { await syncActivities(allowCreation: false) }

}

// The toggle sets `value` to the state the user sees, so a tap never flips a task the other way
// when the stored state and the widget briefly disagree.
struct CheckReminderIntent: SetValueIntent, LiveActivityIntent {
    static var title: LocalizedStringResource = "Marcar tarea"
    @Parameter(title: "Recordatorio") var reminderId: String
    @Parameter(title: "Tarea") var taskId: String
    @Parameter(title: "Completada") var value: Bool
    init() {}
    init(reminderId: String, taskId: String, done: Bool) { self.reminderId = reminderId; self.taskId = taskId; self.value = done }
    func perform() async throws -> some IntentResult {
        // Persist the tap before returning, but don't lock the toggle while ActivityKit renders it.
        await ReminderStore.change(id: reminderId, itemId: taskId, done: value, waitForActivity: false)
        return .result()
    }
}
struct DeleteReminderIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Borrar recordatorio"
    @Parameter(title: "Recordatorio") var reminderId: String
    init() {}
    init(reminderId: String) { self.reminderId = reminderId }
    func perform() async throws -> some IntentResult { await ReminderStore.change(id: reminderId, delete: true); return .result() }
}

struct DismissReminderIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Quitar de la pantalla bloqueada"
    @Parameter(title: "Aviso") var reminderId: String
    @Parameter(title: "Hora") var due: Double
    init() {}
    init(reminderId: String, due: Double) { self.reminderId = reminderId; self.due = due }
    func perform() async throws -> some IntentResult { await ReminderStore.dismiss(id: reminderId, due: due); return .result() }
}

// MARK: - Workout in progress

struct WorkoutStep: Codable, Hashable { var id: String; var exerciseId: String; var exercise: String; var number: Int; var total: Int; var weight: Double; var reps: Int; var rest: Double; var figure: String? = nil }
/// What the app hands over: every set still to do, so the widget moves on by itself while the app sleeps.
struct WorkoutSession: Codable { var id: String; var title: String; var startedAt: Double; var restUntil: Double?; var sets: [WorkoutStep]; var restSound: Bool? = nil }
struct WorkoutAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable { var title: String; var step: WorkoutStep?; var restUntil: Double?; var english: Bool? = nil }
    var id: String
    var startedAt: Double
}

@MainActor enum WorkoutStore {
    static var session: WorkoutSession? {
        get { ReminderStore.decode("workout", as: WorkoutSession.self) }
        set { if let newValue { ReminderStore.encode(newValue, key: "workout") } else { UserDefaults.standard.removeObject(forKey: "notehub.workout") } }
    }
    /// The workout whose activity was started; if it vanishes, the user swiped it away and it stays away.
    private static var shownId: String? {
        get { UserDefaults.standard.string(forKey: "notehub.workoutShown") }
        set { UserDefaults.standard.set(newValue, forKey: "notehub.workoutShown") }
    }
    private static func target(_ id: String) -> String { "workout:\(id)" }

    static func sync(_ next: WorkoutSession?, allowCreation: Bool) async {
        guard var workout = next else {
            session = nil; shownId = nil
            scheduleRestNotice()
            for activity in Activity<WorkoutAttributes>.activities { await activity.end(nil, dismissalPolicy: .immediate) }
            return
        }
        // Ticks the app has not collected yet win over what it just sent.
        let ticked = Set(ReminderStore.actions.filter { $0.targetId == target(workout.id) }.compactMap(\.itemId))
        workout.sets.removeAll { ticked.contains($0.id) }
        session = workout
        scheduleRestNotice()
        await refresh(allowCreation: allowCreation)
    }

    nonisolated static let restNotice = "workout-rest"
    /// When the notice that is scheduled, or was the last to sound, is due.
    private static var restNoticeAt: Double? {
        get { UserDefaults.standard.object(forKey: "notehub.workoutRestNotice") as? Double }
        set { UserDefaults.standard.set(newValue, forKey: "notehub.workoutRestNotice") }
    }
    /// Sounds when the rest ends, also with the iPhone locked, unless the user turned it off.
    private static func scheduleRestNotice() {
        let now = Date().timeIntervalSince1970
        let end = session.flatMap { $0.restSound == true ? $0.restUntil : nil }.flatMap { $0 > now ? $0 : nil }
        guard end != restNoticeAt else { return }
        // The app clears a rest as soon as it ends; the notice may still be on its way.
        if end == nil, let last = restNoticeAt, last <= now, now - last < 3 { return }
        restNoticeAt = end
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [restNotice])
        center.removeDeliveredNotifications(withIdentifiers: [restNotice])
        guard let end else { return }
        let content = UNMutableNotificationContent()
        content.title = Interface.text("Descanso terminado", "Rest is over")
        content.body = session?.sets.first?.exercise ?? ""
        content.sound = .default
        center.add(UNNotificationRequest(identifier: restNotice, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: end - now, repeats: false))) { error in
            if let error { NSLog("NoteHub: could not schedule the end of the rest: %@", error.localizedDescription) }
        }
    }

    static func complete(workoutId: String, setId: String) async {
        guard var workout = session, workout.id == workoutId, let index = workout.sets.firstIndex(where: { $0.id == setId }) else { return }
        let step = workout.sets.remove(at: index), now = Date().timeIntervalSince1970
        workout.restUntil = step.rest > 0 ? now + step.rest : nil
        session = workout
        scheduleRestNotice()
        ReminderStore.actions.append(ReminderAction(targetId: target(workoutId), kind: "check", itemId: setId, done: true, at: now))
        NotificationCenter.default.post(name: ReminderStore.actionsChanged, object: nil)
        await refresh(allowCreation: false)
    }

    private static func content(_ workout: WorkoutSession) -> ActivityContent<WorkoutAttributes.ContentState> {
        let step = workout.sets.first
        let rest = workout.restUntil.flatMap { $0 > Date().timeIntervalSince1970 ? $0 : nil }
        // It goes stale when the rest ends, which redraws it without the countdown.
        return ActivityContent(state: .init(title: workout.title, step: step, restUntil: rest, english: Interface.english),
                               staleDate: rest.map { Date(timeIntervalSince1970: $0) }, relevanceScore: 75)
    }

    private static func refresh(allowCreation: Bool) async {
        guard let workout = session else { return }
        let all = Activity<WorkoutAttributes>.activities.filter { $0.activityState != .dismissed && $0.activityState != .ended }
        for activity in all where activity.attributes.id != workout.id { await activity.end(nil, dismissalPolicy: .immediate) }
        if let current = all.first(where: { $0.attributes.id == workout.id }) { await current.update(content(workout)); return }
        guard allowCreation, shownId != workout.id, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        do {
            _ = try Activity.request(attributes: WorkoutAttributes(id: workout.id, startedAt: workout.startedAt), content: content(workout), pushType: nil)
            shownId = workout.id
        } catch { NSLog("NoteHub: could not start workout activity: %@", error.localizedDescription) }
    }
}

struct CompleteSetIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Completar serie"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Entrenamiento") var workoutId: String
    @Parameter(title: "Serie") var setId: String
    init() {}
    init(workoutId: String, setId: String) { self.workoutId = workoutId; self.setId = setId }
    func perform() async throws -> some IntentResult { await WorkoutStore.complete(workoutId: workoutId, setId: setId); return .result() }
}
