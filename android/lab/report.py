"""Only the pre-session probe and categorical health messages enter a report."""
import json
import os
from pathlib import Path

def suggestions(check, emulator_crash=False):
    if emulator_crash:
        return ['The Android emulator process crashed (SIGSEGV). The run is incomplete. Repeat the full proof on a fresh guest before assessing the remaining app checks.']
    if not check.get('installed'):
        return ['Check KVM, the AVD boot log and the selected main build artifact.']
    steps=[]
    if check.get('noWhiteBand') is False:
        steps.append('Inspect launch-flash.png and the Chat splash, status bar and WebView background.')
    if check.get('proofStage')=='chatSettings':
        steps.append('Inspect the inbox menu and Settings control positions before the Genie Assistant and Quick actions taps.')
    elif check.get('unifiedLauncher') and not all(check.get(k) for k in ('chatFirst','chatLauncher','unifiedTask','noDuplicateShortcut')):
        steps.append('Check the Chat onboarding route, assistant settings and return to the same inbox task.')
    if not check.get('assistantSelected') or not check.get('homePreserved'):
        steps.append('Inspect Android role holders, the system chooser and the voice interaction service.')
    if not check.get('magicLineY'):
        steps.append('Compare home.png with the assistant screen. Check WebView startup and device viewport scaling.')
    if not check.get('guestAudioLoop'):
        steps.append('Verify the guest port, PCM framing and Web Audio initialization.')
    elif not check.get('assistActivated'):
        steps.append('Inspect the Android KEYCODE_ASSIST route and foreground activity.')
    elif not check.get('duplexFrames') or not check.get('activeLine'):
        steps.append('Replay a short simultaneous mic and reply stream and check the magic line meters.')
    if check.get('assistantOverlay') is False:
        steps.append('Check display-over-apps access and the windowless Android assistant callback.')
    for view in ('homeChat','homeWidget','homeVoice'):
        if check.get(view) is False:
            steps.append(f'Inspect {view}.png, the keyboard, overlay window and resting line after Android Home.')
    if check.get('nativePanels') is False:
        steps.append('Inspect nativeCard, nativeInbox, chat and typing controls. Check for a missing panel binding or fallback.')
    if check.get('nativeWheel') is False:
        steps.append('Check the alarm digit tap target, both wheel bindings and the change between alarm.png and alarm-step.png.')
    if check.get('nativeDrag') is False:
        steps.append('Check the timer button swipe handoff and the return to the compact card.')
    if check.get('visualParity') is False:
        for name,v in check.get('visual',{}).items():
            if v['mean']>8 or v['fractionOver32']>.08:
                steps.append(f'Compare {name}.png and {name}-reference.png at the reported bounds. Check text, masks and scroll offset.')
    if check.get('bottomStable') is False:
        steps.append('Compare the launcher navigation area with both listening screenshots for a raised bar.')
    if check.get('sameViewport') is False:
        steps.append('Compare assistantFrame and directFrame in WindowManager. Check display insets and the saved line position.')
    if check.get('activeLine') and not check.get('phoneKeyProof') and not check.get('proofError'):
        steps.append('Verify Iroh discovery, the phone fingerprint and Android Keystore challenge.')
    return steps

if __name__=='__main__':
    path=Path('proof/checks.json')
    check=json.loads(path.read_text()) if path.is_file() else {}
    temp=os.environ.get('RUNNER_TEMP')
    actions=suggestions(check, bool(temp and (Path(temp)/'genie-emulator-crash').is_file()))
    if os.environ.get('LAB_STATUS')=='failure' and not actions:
        actions=['Check the interactive runner step, the SDK ADB path, the guest transport and Iroh reachability.']
    with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as f:
        print('### Android QA',file=f)
        for key,value in check.items():print(f'- **{key}**  {value}',file=f)
        if actions:print('### Suggested follow-up',file=f)
        for action in actions:
            print('- '+action,file=f)
            print('::warning::'+action)
