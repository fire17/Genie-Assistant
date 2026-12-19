package io.akeyo.genie.qa;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import okhttp3.RequestBody;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import static io.akeyo.genie.qa.PhoneOpenAIProtocol.*;

/** One foreground plan turn. Only the selected workspace has callable functions.
 * https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations */
final class PhoneOpenAIAgent {
    interface Guard { void check() throws Failure; }
    interface Exchange { String send(RequestBody body, JSONArray output) throws Exception; }
    private static final int MAX_CALLS = 24, MAX_REPLAY = 6 * 1024 * 1024;
    private static final String SPACE = "genie";

    static String run(JSONArray models, String model, String effort, JSONArray history, JSONArray media,
                      PhoneAgentTools tools, Guard guard, Exchange exchange) throws Exception {
        JSONObject selected = select(models, model, effort);
        JSONArray allowed = selected.getJSONArray("media");
        Set<String> names = new HashSet<>(), seen = new HashSet<>();
        JSONArray functions = new JSONArray(), specs = tools.specs();
        for (int i = 0; i < specs.length(); i++) {
            JSONObject spec = specs.getJSONObject(i);
            String name = field(spec, "name");
            require(name.matches("[A-Za-z0-9_-]{1,64}") && names.add(name));
            functions.put(new JSONObject().put("type", "function").put("name", name)
                .put("description", field(spec, "description")).put("parameters", spec.getJSONObject("parameters"))
                .put("strict", false));
        }
        require(!names.isEmpty());
        JSONArray namespace = new JSONArray().put(new JSONObject().put("type", "namespace")
            .put("name", SPACE).put("description", "Tools for this conversation's workspace.").put("tools", functions));
        // HTTP carries the entire turn on every step. Reuse encoded items so
        // earlier tool images aren't rebuilt or copied into another JSON tree.
        ArrayList<byte[]> replay = new ArrayList<>();
        int remaining = MAX_REPLAY;
        for (;;) {
            guard.check();
            JSONObject body = request(selected.getString("id"), history, effort, media != null && media.length() > 0)
                .put("instructions", tools.instructions()).put("tools", namespace);
            JSONArray output = new JSONArray();
            String text = exchange.send(PhoneOpenAIInput.create(body, allowed, media, replay), output);
            guard.check();
            if (!text.isEmpty()) return text;

            // Validate the complete batch before performing even its first action.
            // Stateful writes must never run on deltas, a cutoff or a repeated ID.
            JSONArray calls = new JSONArray(), args = new JSONArray();
            for (int i = 0; i < output.length(); i++) {
                JSONObject item = output.optJSONObject(i);
                if (item == null || !"completed".equals(item.optString("status", "completed")))
                    throw new Failure("reply-incomplete");
                String type = item.optString("type");
                if ("function_call".equals(type)) {
                    if (seen.size() >= MAX_CALLS) throw new Failure("agent-limit");
                    if (!names.contains(item.opt("name")) || !SPACE.equals(item.optString("namespace", SPACE))
                            || !seen.add(field(item, "call_id"))) throw new Failure("reply-fields");
                    JSONTokener json = new JSONTokener(field(item, "arguments"));
                    try {
                        Object value = json.nextValue();
                        if (!(value instanceof JSONObject) || json.nextClean() != 0) throw new Failure("reply-fields");
                        args.put(value);
                    } catch (org.json.JSONException e) { throw new Failure("reply-fields"); }
                    calls.put(item);
                } else if (!"reasoning".equals(type)
                        && !("message".equals(type) && "assistant".equals(item.opt("role"))))
                    throw new Failure("reply-fields");
                remaining = append(replay, item, remaining);
            }
            if (calls.length() == 0) throw new Failure("reply-empty");
            for (int i = 0; i < calls.length(); i++) {
                JSONObject call = calls.getJSONObject(i);
                guard.check();
                JSONObject result = tools.call(call.getString("name"), args.getJSONObject(i));
                guard.check();
                JSONObject reply = new JSONObject().put("type", "function_call_output")
                    .put("call_id", call.getString("call_id")).put("output", value(result, contains(allowed, "image")));
                remaining = append(replay, reply, remaining);
            }
        }
    }

    private static int append(ArrayList<byte[]> replay, JSONObject item, int remaining) throws Failure {
        byte[] encoded = item.toString().getBytes(StandardCharsets.UTF_8);
        if (encoded.length > remaining) throw new Failure("agent-limit");
        replay.add(encoded);
        return remaining - encoded.length;
    }

    private static Object value(JSONObject result, boolean images) throws Exception {
        boolean success = result.getBoolean("success");
        String text = result.getString("text");
        String image = result.optString("image", "");
        if (success && !image.isEmpty() && !images) {
            success = false;
            text = "This model cannot receive images.";
        }
        String status = new JSONObject().put("success", success).put("text", text).toString();
        if (!success || image.isEmpty()) return status;
        require(image.startsWith("data:image/jpeg;base64,"));
        return new JSONArray().put(new JSONObject().put("type", "input_text").put("text", status))
            .put(new JSONObject().put("type", "input_image").put("image_url", image).put("detail", "auto"));
    }
}
