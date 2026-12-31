import UIKit
import Capacitor
import UserNotifications

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        AppTheme.apply(to: window)
        window?.rootViewController = NoteHubViewController()
        window?.makeKeyAndVisible()

        if let response = connectionOptions.notificationResponse,
           response.actionIdentifier == UNNotificationDefaultActionIdentifier,
           let id = response.notification.request.content.userInfo["targetId"] as? String {
            open(id)
        }
        openLinkedItem(connectionOptions.urlContexts)
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    private func open(_ id: String) {
        Task { @MainActor in
            ReminderStore.navigationRequest = .init(targetId: id)
            NotificationCenter.default.post(name: Notification.Name("NoteHubNotificationOpened"), object: nil)
        }
    }
    private func openLinkedItem(_ contexts: Set<UIOpenURLContext>) {
        if let id = contexts.lazy.compactMap({ ReminderStore.linkedItem($0.url) }).first { open(id) }
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        NotificationPermission.check(presentingFrom: window)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        openLinkedItem(URLContexts)
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
