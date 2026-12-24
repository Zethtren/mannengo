import ObjectiveC
import WebKit

/// Lets a page open the keyboard by putting the cursor in a field itself, as PIN screens do.
///
/// iOS only opens it when the user tapped the field, and has no public setting for this in a web view.
/// This wraps the private method that receives the "was it a tap?" answer and always says yes. Apple could
/// change that method in any iOS update; then this does nothing and `isActive` is false.
enum ScriptedFocusKeyboard {
    private(set) static var isActive = false

    static func enable() {
        guard !isActive, let view = NSClassFromString("WKContentView") else { return }
        let selector = sel_getUid("_elementDidFocus:userIsInteracting:blurPreviousNode:activityStateChanges:userObject:")
        guard let method = class_getInstanceMethod(view, selector) else { return }
        typealias Function = @convention(c) (AnyObject, Selector, UnsafeRawPointer, Bool, Bool, UInt, AnyObject?) -> Void
        let original = unsafeBitCast(method_getImplementation(method), to: Function.self)
        let replacement: @convention(block) (AnyObject, UnsafeRawPointer, Bool, Bool, UInt, AnyObject?) -> Void = {
            original($0, selector, $1, true, $3, $4, $5)
        }
        method_setImplementation(method, imp_implementationWithBlock(replacement))
        isActive = true
    }
}
