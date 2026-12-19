package io.akeyo.genie.qa;

import org.json.JSONArray;
import org.json.JSONObject;

/** One user-requested turn. Only scoped virtual paths cross the model boundary. */
interface PhoneAgentTools {
    /** Flat function descriptors containing name, description and parameters (JSON Schema). */
    JSONArray specs() throws Exception;
    String instructions();
    /** Returns {text, success, image?}. image is a JPEG data URL, never a filename. */
    JSONObject call(String name, JSONObject args) throws Exception;
}
