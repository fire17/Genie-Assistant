import SwiftUI
import WebKit
import ContactsUI
import MessageUI
import SafariServices

@main
struct GenieApp: App {
    var body: some Scene {
        WindowGroup {
            ChatWindow().ignoresSafeArea(.container).preferredColorScheme(.dark)
        }
    }
}

private struct ChatWindow: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> ChatController { ChatController() }
    func updateUIViewController(_ controller: ChatController, context: Context) {}
}

private let home = URL(string: "https://assistant.akeyo.io/")!

private func trusted(_ url: URL?) -> Bool {
    guard let url, url.scheme == "https", url.host == home.host, url.user == nil,
          url.password == nil, url.port == nil || url.port == 443,
          url.query == nil else { return false }
    return ["/", "/index.html", "/iphone/app.html"].contains(url.path)
}

// Keep WebKit's strong reference out of the controller's ownership graph.
private final class PickerBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var owner: ChatController?
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let owner, message.webView === owner.web, message.frameInfo.isMainFrame,
              trusted(message.frameInfo.request.url), trusted(owner.web.url),
              message.body as? String == "pick" else {
            replyHandler(nil, "Unavailable")
            return
        }
        owner.pick(replyHandler)
    }
}

private final class ChatController: UIViewController, WKNavigationDelegate, WKUIDelegate,
                                    CNContactPickerDelegate, MFMessageComposeViewControllerDelegate {
    fileprivate var web: WKWebView!
    private var pending: ((Any?, String?) -> Void)?
    private let retry = UIButton(configuration: .tinted())
    private let spinner = UIActivityIndicatorView(style: .large)
    private var restarted = false
    private let hebrew = Locale.preferredLanguages.first?.hasPrefix("he") == true

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        let bridge = PickerBridge()
        bridge.owner = self
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "genieContacts")
        config.allowsInlineMediaPlayback = true
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.isOpaque = false
        view.backgroundColor = UIColor(red: 0.08, green: 0.14, blue: 0.23, alpha: 1)
        view.tintColor = .systemMint
        retry.setTitle(hebrew ? "טעינה מחדש של ג׳יני" : "Reload Genie Chat", for: .normal)
        retry.addTarget(self, action: #selector(start), for: .touchUpInside)
        for child in [web!, retry, spinner] as [UIView] {
            child.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(child)
        }
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.topAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            retry.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            retry.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor)
        ])
        start()
    }

    @objc private func start() {
        retry.isHidden = true
        spinner.startAnimating()
        web.load(URLRequest(url: home, timeoutInterval: 30))
    }

    private func failed() {
        spinner.stopAnimating()
        retry.isHidden = false
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        spinner.stopAnimating()
        retry.isHidden = true
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { failed() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { failed() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        finishPick([])
        if restarted { failed() } else { restarted = true; start() }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if action.targetFrame?.isMainFrame == true, trusted(url) {
            finishPick([])
            decisionHandler(.allow)
            return
        }
        if action.targetFrame?.isMainFrame == false, url?.scheme == "https", url?.host == home.host {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        guard action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
              trusted(webView.url), let url, presentedViewController == nil else { return }
        if url.scheme == "https" {
            present(SFSafariViewController(url: url), animated: true)
        } else if url.absoluteString.range(of: #"^(sms|tel):(?:\+[1-9][0-9]{6,14}|[0-9]{5,15})$"#,
                                           options: .regularExpression) != nil {
            if url.scheme == "sms" && MFMessageComposeViewController.canSendText() {
                let composer = MFMessageComposeViewController()
                composer.messageComposeDelegate = self
                composer.recipients = [String(url.absoluteString.dropFirst(4))]
                present(composer, animated: true)
            } else {
                UIApplication.shared.open(url)
            }
        }
    }

    func messageComposeViewController(_ controller: MFMessageComposeViewController,
                                      didFinishWith result: MessageComposeResult) {
        controller.dismiss(animated: true) { [weak self] in
            guard let self, result == .failed else { return }
            let alert = UIAlertController(title: self.hebrew ? "השליחה נכשלה" : "Message failed",
                                          message: nil, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: self.hebrew ? "סגירה" : "Close", style: .default))
            self.present(alert, animated: true)
        }
    }

    fileprivate func pick(_ reply: @escaping (Any?, String?) -> Void) {
        guard pending == nil, presentedViewController == nil, view.window != nil,
              UIApplication.shared.applicationState == .active else { reply([], nil); return }
        pending = reply
        let picker = CNContactPickerViewController()
        picker.delegate = self
        picker.predicateForEnablingContact = NSPredicate(format: "phoneNumbers.@count > 0")
        picker.displayedPropertyKeys = [CNContactPhoneNumbersKey]
        present(picker, animated: true)
    }

    private func finishPick(_ rows: [[String: Any]]) {
        let reply = pending
        pending = nil
        reply?(trusted(web.url) ? rows : [], nil)
    }

    func contactPickerDidCancel(_ picker: CNContactPickerViewController) { finishPick([]) }

    func contactPicker(_ picker: CNContactPickerViewController, didSelect contacts: [CNContact]) {
        let rows: [[String: Any]] = contacts.map { contact in
            let name = CNContactFormatter.string(from: contact, style: .fullName) ?? ""
            return ["name": name, "tel": contact.phoneNumbers.map { $0.value.stringValue }]
        }
        finishPick(rows)
    }
}
