"""Compile the native picker with Android 35 and verify tickets offline."""
from pathlib import Path
import os
import subprocess
import tempfile

root = Path(__file__).resolve().parent
platform = Path(os.environ['ANDROID_HOME']) / 'platforms/android-35/android.jar'
with tempfile.TemporaryDirectory() as temp:
    context = Path(temp)/'GenieChat.java'
    context.write_text('''package io.akeyo.genie.qa;
final class GenieChat extends android.app.Activity {boolean consumeSmsGesture(){return false;}}
final class ChatDocument {static final String AUTH="io.akeyo.genie.qa.document";}
''')
    files = [root/'app'/(name+'.java') for name in ('ChatCapture','GalleryTicket','ChatGallery','ChatSaveCopy')]
    subprocess.run(['javac','--release','8','-encoding','UTF-8','-cp',str(platform),'-d',temp,*files,
                    context,root/'tests/GalleryTicketTest.java'],check=True)
    subprocess.run(['java','-ea','-cp',os.pathsep.join([temp,str(platform)]),'io.akeyo.genie.qa.GalleryTicketTest'],check=True)
