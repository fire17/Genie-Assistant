# Genie for iPhone

This iPhone beta target runs the shared HTTPS inbox in WebKit with an iOS contact picker and Messages composer. The picker returns only the selected names and phone numbers. It has no address book entitlement. Web and app storage are separate. Reconnect accounts on first use. Network access is required at launch. The app cannot read the Messages database. Carrier messaging via TelephonyMessagingKit requires separate eligibility, signing and default app selection.

## Compile and distribute

Use Xcode 26 or later and XcodeGen. Run `bash ios/archive.sh "$TMPDIR/Genie.xcarchive"` from a clean revision with an unused absolute output path outside the repository. Set GENIE_BUILD to a new positive build number. The manual **Genie iPhone archive** workflow also builds an unsigned device archive from main. It has no access to signing secrets. Simulator and signing are separate.

Create the app record for `dev.fire17.geniechat` in App Store Connect. On a trusted Mac verify the archive source and app identifier, set ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH and APPLE_TEAM_ID in the private environment, then run `bash ios/upload.sh /path/to/Genie.xcarchive`. Apple's cloud signing happens at export. Review processing, encryption compliance and beta information before requesting external testing. No tester is added automatically.

Check launch, offline retry, contact selection and cancellation, number selection, Messages dismissal, keyboard, file attachments, Hebrew, sign-in and resumption on a real iPhone. Browser push subscriptions do not transfer to the native app.
