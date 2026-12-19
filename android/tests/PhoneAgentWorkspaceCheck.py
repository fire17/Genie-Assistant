"""Exercise the real phone workspace on local temporary files with a synthetic media worker."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]

# Match the native worker's input and output contract. Codec behavior is
# exercised separately in PhoneAgentMediaCheck. No real media or account data.
MEDIA = """
package io.akeyo.genie.qa;
import java.io.*;
import java.nio.file.*;
import org.json.JSONObject;

final class PhoneAgentMedia {
    static int invocations;
    static boolean fail, cancel;
    static JSONObject run(String action, File source, File output, JSONObject args) throws Exception {
        ++invocations;
        if (!source.isFile() || !source.getName().equals("clip.mp4") || source.length()!=3)
            throw new AssertionError("Unexpected media input");
        JSONObject info=new JSONObject().put("operation",action);
        if (args.has("time_ms")) info.put("position",args.getLong("time_ms"));
        if ("info".equals(action) || "waveform".equals(action)) {
            if (output!=null) throw new AssertionError("Inspection opened an output");
        } else {
            if (!output.getName().startsWith(".job-") || !output.getParentFile().getName().equals("out"))
                throw new AssertionError("Output must be staged inside the workspace");
            Files.write(output.toPath(),new byte[]{1,2,3},StandardOpenOption.CREATE_NEW);
            if (fail) throw new IOException(output.getAbsolutePath());
            if (cancel) Thread.currentThread().interrupt();
        }
        return info;
    }
}
"""

if __name__ == "__main__":
    deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
    with tempfile.TemporaryDirectory() as tmp:
        jar = deps["dependency"](deps["DESKTOP"][1], Path(tmp), "--ci" in sys.argv)
        mock = Path(tmp) / "PhoneAgentMedia.java"
        mock.write_text(MEDIA, encoding="utf-8")
        subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-cp", jar, "-d", tmp,
                        ROOT / "app/PhoneAgentTools.java", ROOT / "app/PhoneAgentWorkspace.java",
                        ROOT / "app/PhoneAgentReturn.java", mock,
                        ROOT / "tests/PhoneAgentWorkspaceTest.java"], check=True)
        subprocess.run(["java", "-cp", os.pathsep.join([tmp, jar]),
                        "io.akeyo.genie.qa.PhoneAgentWorkspaceTest", tmp], check=True, timeout=25)
