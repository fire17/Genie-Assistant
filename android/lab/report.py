"""Only the pre-session probe and categorical health messages enter a report."""
import json
import os
from pathlib import Path

def suggestions(check):
    if not check.get('installed'):
        return ['Check KVM, the AVD boot log and the selected main build artifact.']
    steps=[]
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
    if check.get('activeLine') and not check.get('phoneKeyProof'):
        steps.append('Verify Iroh discovery, the phone fingerprint and Android Keystore challenge.')
    return steps

if __name__=='__main__':
    path=Path('proof/checks.json')
    check=json.loads(path.read_text()) if path.is_file() else {}
    actions=suggestions(check)
    if os.environ.get('LAB_STATUS')=='failure' and not actions:
        actions=['Check the interactive runner step, the SDK ADB path, the guest transport and Iroh reachability.']
    with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as f:
        print('### Android QA',file=f)
        for key,value in check.items():print(f'- **{key}**  {value}',file=f)
        if actions:print('### Suggested follow-up',file=f)
        for action in actions:
            print('- '+action,file=f)
            print('::warning::'+action)
