package io.akeyo.genie.qa;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import org.json.*;

/** Synthetic protocol only. No account, provider request, browser, or executable. */
public final class PhoneCodexTest {
    private static final String THREAD="00000000-0000-4000-8000-000000000001";
    private static final String OTHER="00000000-0000-4000-8000-000000000002";
    private static final String BINDING=String.join("",Collections.nCopies(64,"a"));
    private static final String SESSION=THREAD+":"+BINDING;
    private static final String PROMPT="שלום\n\"-p\"";
    private static final String CWD="/empty";
    private interface Attempt { void run() throws Exception; }
    private static void check(boolean value) { if (!value) throw new AssertionError(); }
    private static void blocked(String reason, Attempt attempt) throws Exception {
        try { attempt.run(); throw new AssertionError("Expected "+reason); }
        catch (IOException failure) { check(reason.equals(failure.getMessage())); }
    }
    private static JSONObject obj(Object... kv) throws JSONException {
        JSONObject value=new JSONObject();
        for (int i=0;i<kv.length;i+=2) value.put((String)kv[i],kv[i+1]);
        return value;
    }
    private static InputStream bytes(String value) {
        return new ByteArrayInputStream(value.getBytes(StandardCharsets.UTF_8));
    }
    private static JSONObject config() throws Exception {
        List<String> flags=PhoneCodexProtocol.command("executable");
        check(flags.subList(0,3).equals(Arrays.asList("executable","--listen","stdio://")));
        JSONObject off=obj();
        for (String option : flags) if (option.startsWith("features.") && option.endsWith("=false"))
            off.put(option.substring(9,option.indexOf('=')),false);
        check(off.has("shell_tool") && off.has("unified_exec") && off.has("code_mode") && off.has("plugins"));
        check(flags.contains("forced_login_method=\"chatgpt\"") && flags.contains("web_search=\"disabled\""));
        return obj("model_provider","openai","forced_login_method","chatgpt","cli_auth_credentials_store","file",
            "chatgpt_base_url","https://chatgpt.com/backend-api/","sandbox_mode","read-only",
            "approval_policy","never","web_search","disabled","features",off,
            "analytics",obj("enabled",false),"mcp_servers",obj("example",obj("enabled",false)),
            "otel",obj("exporter","none","trace_exporter","none","metrics_exporter","none",
                "log_user_prompt",false,"log_agent_responses",false));
    }
    private static JSONObject account() throws Exception {
        return obj("type","chatgpt","email","owner@example.invalid","planType","plus");
    }
    private static JSONObject credits() throws Exception { return obj("balance","0.00","hasCredits",false,"unlimited",false); }
    private static JSONObject limits() throws Exception {
        return obj("limitId","codex","planType","plus","credits",credits(),"primary",obj("usedPercent",10),
            "secondary",obj("usedPercent",90),"spendControlReached",false);
    }
    private static JSONObject rates(JSONObject limit) throws Exception {
        return obj("rateLimits",limit,"rateLimitsByLimitId",obj("codex",limit));
    }
    private static String owner() throws Exception { return PhoneCodexProtocol.checkAccount(account(),rates(limits())); }
    private static void billing() throws Exception {
        check(owner().matches("[0-9a-f]{64}") && !owner().equals(BINDING));
        for (String plan : new String[]{"plus","pro","prolite","promax"})
            check(PhoneCodexProtocol.checkAccount(account().put("planType",plan),rates(limits().put("planType",plan))).equals(owner()));
        blocked("signin",()->PhoneCodexProtocol.checkAccount(account().put("type","apiKey"),rates(limits())));
        for (String plan : new String[]{"free","team","enterprise",""})
            blocked("subscription",()->PhoneCodexProtocol.checkAccount(account().put("planType",plan),rates(limits())));
        for (Object money : new Object[]{JSONObject.NULL,obj(),credits().put("balance","0.01"),
                credits().put("balance","bad"),credits().put("hasCredits",true),credits().put("unlimited",true),
                credits().put("unlimited","false")})
            blocked("credits",()->PhoneCodexProtocol.checkAccount(account(),rates(limits().put("credits",money))));
        for (JSONObject limit : new JSONObject[]{limits().put("primary",JSONObject.NULL),
                limits().put("secondary",obj("usedPercent",100)),limits().put("primary",obj("usedPercent",-1)),
                limits().put("primary",obj("usedPercent","10")),limits().put("spendControlReached",true),
                limits().put("rateLimitReachedType","limit")})
            blocked("limit",()->PhoneCodexProtocol.checkAccount(account(),rates(limit)));
        for (Object buckets : new Object[]{obj(),new JSONArray(),obj("codex",limits().put("planType","pro")),
                obj("codex",limits().put("credits",credits().put("balance","1")))})
            blocked("unavailable",()->PhoneCodexProtocol.checkAccount(account(),rates(limits()).put("rateLimitsByLimitId",buckets)));
        blocked("unavailable",()->PhoneCodexProtocol.checkAccount(account(),rates(limits().put("limitId","other"))));
        blocked("unsafe",()->PhoneCodexProtocol.checkConfig(config().put("model_provider","other")));
        blocked("unsafe",()->PhoneCodexProtocol.checkConfig(config().put("notify",new JSONArray().put("example"))));
        JSONObject unsafe=config();
        unsafe.getJSONObject("features").put("shell_tool",true);
        blocked("unsafe",()->PhoneCodexProtocol.checkConfig(unsafe));
    }
    private static JSONObject event(String method, JSONObject params) throws Exception {
        return obj("method",method,"params",params);
    }
    private static JSONObject answer(String thread, String turn, String phase, String text) throws Exception {
        return event("item/completed",obj("threadId",thread,"turnId",turn,
            "item",obj("type","agentMessage","phase",phase,"text",text)));
    }
    private static JSONObject done(String status) throws Exception {
        return event("turn/completed",obj("threadId",THREAD,"turn",obj("id","current","status",status)));
    }
    private static final class Wire {
        final StringBuilder input=new StringBuilder();
        final ByteArrayOutputStream output=new ByteArrayOutputStream();
        File mediaRoot;
        int seq;
        Wire packet(JSONObject frame) { input.append(frame).append('\n'); return this; }
        Wire result(JSONObject data) throws Exception { return packet(obj("id",++seq,"result",data)); }
        Wire init() throws Exception { return result(obj()).result(obj("config",config())); }
        Wire prepare() throws Exception { return init().result(obj("account",account())).result(rates(limits())); }
        Wire thread(String id) throws Exception {
            return result(obj("thread",obj("id",id),"approvalPolicy","never","modelProvider","openai",
                "sandbox",obj("type","readOnly","networkAccess",false)));
        }
        Wire recheck(JSONObject limit) throws Exception {
            return thread(THREAD).result(obj("data",new JSONArray())).result(obj("account",account())).result(rates(limit));
        }
        Wire ack() throws Exception { return result(obj("turn",obj("id","current"))); }
        PhoneCodexProtocol server() throws Exception {
            PhoneCodexProtocol server=new PhoneCodexProtocol(bytes(input.toString()),output,mediaRoot);
            server.initialize();
            return server;
        }
        JSONObject reply(String session) throws Exception { return server().reply(owner(),BINDING,session,PROMPT,CWD); }
        JSONObject agent(String session,PhoneAgentTools tools) throws Exception {
            return server().reply(owner(),BINDING,session,PROMPT,CWD,"","",null,tools);
        }
        JSONObject response(Object id) throws Exception {
            for (String line:output.toString("UTF-8").split("\n")) {
                JSONObject frame=new JSONObject(line);
                if (!frame.has("method") && id.equals(frame.opt("id"))) return frame;
            }
            throw new AssertionError("Missing response "+id);
        }
        JSONObject nth(String method,int index)throws Exception{
            for(String line:output.toString("UTF-8").split("\n")){
                JSONObject frame=new JSONObject(line);
                if(method.equals(frame.optString("method"))&&--index==0)return frame.getJSONObject("params");
            }
            return null;
        }
        JSONObject sent(String method) throws Exception {
            for (String line : output.toString("UTF-8").split("\n")) {
                JSONObject data=new JSONObject(line);
                if (method.equals(data.opt("method"))) return data.getJSONObject("params");
            }
            return null;
        }
        void refuse(String reason, String session) throws Exception {
            blocked(reason,()->reply(session));
            check(sent("turn/start")==null);
        }
    }
    private static void login() throws Exception {
        String url="https://auth.openai.com/oauth/authorize?response_type=code&state=synthetic"+
            "&code_challenge=synthetic&code_challenge_method=S256&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback";
        JSONObject login=obj("type","chatgpt","authUrl",url,"loginId","example");
        JSONObject done=event("account/login/completed",obj("loginId","example","success",true));
        JSONObject other=event("account/login/completed",obj("loginId","other","success",false));
        Wire wire=new Wire().init().result(login).packet(other).packet(done);
        StringBuilder shown=new StringBuilder();
        wire.server().login(shown::append);
        check(shown.toString().equals(url) && !wire.output.toString("UTF-8").contains("oauth/authorize"));
        check("chatgpt".equals(wire.sent("account/login/start").opt("type")));
        check(PhoneCodexProtocol.browserLoginUrl(url.replace("127.0.0.1","localhost")));
        for(String bad:new String[]{url.replace("openai.com","openai.com.example.invalid"),
            url.replace("https:","http:"),url.replace("auth.openai.com","name@auth.openai.com"),
            url.replace("authorize","elsewhere"),url.replace("127.0.0.1","example.invalid"),
            url.replace("1455","70000"),url.replace("S256","plain"),url+"#else",
            url+"&redirect_uri=invalid",url+"&%73tate=invalid",url.replace("callback","other")}){
            login.put("authUrl",bad);
            blocked("unsafe",()->new Wire().init().result(login).packet(done).server().login(v->{throw new AssertionError();}));
        }
        login.put("authUrl",url);
        blocked("signin",()->new Wire().init().result(login)
            .packet(event("account/login/completed",obj("loginId","example","success",false))).server().login(v->{}));
        login.put("type","chatgptDeviceCode");
        blocked("unsafe",()->new Wire().init().result(login).packet(done).server().login(v->{throw new AssertionError();}));
        JSONObject codeLogin=obj("type","chatgptDeviceCode","verificationUrl",PhoneCodexProtocol.DEVICE_PAGE,
            "loginId","example","userCode","DEMO-ONLY");
        Wire byCode=new Wire().init().result(codeLogin).packet(done);
        byCode.server().deviceLogin(v->check(v.equals("DEMO-ONLY")));
        check("chatgptDeviceCode".equals(byCode.sent("account/login/start").opt("type")));
        codeLogin.put("verificationUrl","https://auth.openai.com.example.invalid/codex/device");
        blocked("unsafe",()->new Wire().init().result(codeLogin).packet(done).server().deviceLogin(v->{throw new AssertionError();}));
        Wire probe=new Wire().init().result(obj("account",JSONObject.NULL));
        check(probe.server().readAccount()==null && probe.sent("account/login/start")==null && probe.sent("thread/start")==null);
    }
    private static void conversations() throws Exception {
        for (String previous : new String[]{"",SESSION}) {
            Wire wire=new Wire().prepare().recheck(limits())
                .packet(event("item/commandExecution/requestApproval",obj()).put("id",50))
                .packet(event("account/chatgptAuthTokens/refresh",obj()).put("id",51))
                .packet(answer(THREAD,"current","final_answer","Answer")).ack()
                .packet(answer(OTHER,"current","final_answer","other"))
                .packet(answer(THREAD,"old","final_answer","old"))
                .packet(answer(THREAD,"current","commentary","commentary")).packet(done("completed"));
            JSONObject response=wire.reply(previous);
            check(response.getString("text").equals("Answer") && response.getString("session").equals(SESSION));
            check(!wire.output.toString("UTF-8").contains("owner@example.invalid"));
            check(wire.output.toString("UTF-8").split("-32601").length==3);
            JSONObject thread=wire.sent(previous.isEmpty()?"thread/start":"thread/resume");
            if (!previous.isEmpty()) check(THREAD.equals(thread.opt("threadId")) && wire.sent("thread/start")==null);
            check(Boolean.FALSE.equals(thread.getJSONObject("config").opt("mcp_servers.example.enabled")));
            JSONObject turn=wire.sent("turn/start");
            check(turn.getJSONArray("environments").length()==0 && "never".equals(turn.opt("approvalPolicy")));
            check(turn.getJSONArray("input").getJSONObject(0).getString("text").equals(PROMPT));
        }
        new Wire().prepare().refuse("resume",THREAD+":"+owner());
        new Wire().prepare().thread(OTHER).refuse("unsafe",SESSION);
        new Wire().prepare().packet(obj("id",5,"error",obj("message","private"))).refuse("resume",SESSION);
        new Wire().prepare().packet(event("account/updated",obj())).refuse("account","");
        new Wire().prepare().thread(THREAD).result(obj("data",new JSONArray().put(obj("runtimeStatus","ready")))).refuse("unsafe","");
        new Wire().prepare().recheck(limits().put("credits",credits().put("balance","2"))).refuse("credits","");
        new Wire().prepare().packet(event("account/rateLimits/updated",rates(limits().put("spendControlReached",true)))).refuse("limit","");
        for (JSONObject event : new JSONObject[]{event("account/updated",obj()),done("failed"),done("completed")}) {
            Wire wire=new Wire().prepare().recheck(limits()).ack().packet(event);
            blocked("uncertain",()->wire.reply(""));
            int sent=0;
            for (String line:wire.output.toString("UTF-8").split("\n"))
                if ("turn/start".equals(new JSONObject(line).opt("method"))) sent++;
            check(sent==1);
        }
    }
    private static JSONObject model(String id, boolean preferred, String... inputs) throws Exception {
        return obj("id","picker-"+id,"model",id,"displayName","Model "+id,"isDefault",preferred,"hidden",false,
            "defaultReasoningEffort","medium","supportedReasoningEfforts",new JSONArray()
                .put(obj("reasoningEffort","medium")).put(obj("reasoningEffort","high")).put(obj("reasoningEffort","high")),
            "inputModalities",new JSONArray(Arrays.asList(inputs)),"accessProgram","private");
    }
    private static Wire catalog() throws Exception {
        JSONObject legacy=model("old",false);
        legacy.remove("inputModalities");
        return new Wire().prepare().result(obj("data",new JSONArray()
            .put(model("hidden",true).put("hidden",true)).put(model("words",false,"text")),"nextCursor","next"))
            .result(obj("data",new JSONArray().put(model("multimodal",true,"text","audio","image","video"))
                .put(legacy).put(model("words",false,"text")),"nextCursor",JSONObject.NULL));
    }
    private static final String IMAGE="data:image/jpeg;base64,/9j/2Q==";
    private static final class Tools implements PhoneAgentTools {
        int calls;
        public JSONArray specs() throws Exception {
            return new JSONArray().put(obj("name","workspace","description","Inspect workspace",
                "parameters",obj("type","object","properties",obj("action",obj("type","string")))));
        }
        public String instructions(){return "Use the scoped workspace.";}
        public JSONObject call(String name,JSONObject args) throws Exception {
            check("workspace".equals(name));
            calls++;
            String action=args.getString("action");
            if ("exception".equals(action)) throw new IOException("/private/example");
            if ("limit".equals(action)) throw new IOException("agent-limit");
            if ("url".equals(action)) return obj("success",true,"text","example","image","https://example.invalid/image");
            return obj("success",true,"text",action,"image",IMAGE);
        }
    }
    private static JSONObject invocation(Object id,String call,String action) throws Exception {
        return event("item/tool/call",obj("threadId",THREAD,"turnId","current","callId",call,
            "namespace",JSONObject.NULL,"tool","workspace","arguments",obj("action",action))).put("id",id);
    }
    private static Wire complete(Wire wire) throws Exception {
        return wire.packet(answer(THREAD,"current","final_answer","finished")).packet(done("completed"));
    }
    private static void workspace() throws Exception {
        String agent="agent:v1:"+SESSION;
        for (String previous:new String[]{"",agent}) {
            Tools tools=new Tools();
            Wire wire=catalog().recheck(limits());
            // Bidirectional RPC may reuse the same numeric ID as turn/start.
            // Delay all side effects until the server confirms the active turn.
            int collision=wire.seq+1;
            wire.packet(invocation(collision,"a","inspect")).ack()
                .packet(invocation("next","b","exception"))
                .packet(invocation("duplicate","a","inspect"))
                .packet(invocation(collision,"duplicate-id","inspect"))
                .packet(event("item/commandExecution/requestApproval",obj()).put("id","approval"));
            for (String key:new String[]{"tool","namespace","threadId","turnId","arguments","callId"}) {
                JSONObject bad=invocation(key,"bad-"+key,"inspect");
                bad.getJSONObject("params").put(key,key.equals("callId")?"":"other");
                wire.packet(bad);
            }
            JSONObject result=complete(wire).agent(previous,tools);
            check(agent.equals(result.getString("session")) && tools.calls==2);
            check("finished".equals(result.getString("text")));
            JSONObject start=wire.sent(previous.isEmpty()?"thread/start":"thread/resume");
            check("read-only".equals(start.getString("sandbox")) && "never".equals(start.getString("approvalPolicy")));
            check(start.getString("developerInstructions").contains(tools.instructions()));
            check(wire.sent("turn/start").getJSONArray("environments").length()==0);
            if (previous.isEmpty()) {
                JSONObject spec=start.getJSONArray("dynamicTools").getJSONObject(0);
                check("function".equals(spec.getString("type")) && "workspace".equals(spec.getString("name")));
                check("object".equals(spec.getJSONObject("inputSchema").getString("type")) && spec.length()==4);
            } else {
                check(THREAD.equals(start.getString("threadId")) && !start.has("dynamicTools"));
            }
            JSONObject ok=wire.response(collision).getJSONObject("result");
            JSONArray items=ok.getJSONArray("contentItems");
            check(ok.getBoolean("success") && "inputText".equals(items.getJSONObject(0).opt("type"))
                && "inspect".equals(items.getJSONObject(0).opt("text")));
            check("inputImage".equals(items.getJSONObject(1).opt("type")) && IMAGE.equals(items.getJSONObject(1).opt("imageUrl")));
            check(!wire.response("next").getJSONObject("result").getBoolean("success"));
            String sent=wire.output.toString("UTF-8");
            check(!sent.contains("private") && !sent.contains(BINDING) && !sent.contains("owner@example.invalid"));
            check(wire.response("approval").getJSONObject("error").getInt("code")==-32601);
            for (String id:new String[]{"duplicate","tool","namespace","threadId","turnId","arguments","callId"})
                check(wire.response(id).getJSONObject("error").getInt("code")==-32602);
        }
        Wire classic=complete(new Wire().prepare().recheck(limits()).ack().packet(invocation(99,"a","inspect")));
        classic.reply("");
        check(!classic.sent("thread/start").has("dynamicTools") && classic.response(99).has("error"));
        new Wire().prepare().refuse("resume",agent);
        blocked("resume",()->new Wire().prepare().agent(SESSION,new Tools()));
        Wire words=complete(catalog().recheck(limits()).ack().packet(invocation(78,"a","inspect")));
        words.server().reply(owner(),BINDING,"",PROMPT,CWD,"words","",null,new Tools());
        check(!words.response(78).getJSONObject("result").getBoolean("success"));
        check(!words.output.toString("UTF-8").contains("base64"));
        for (String action:new String[]{"limit","url"}) {
            Wire denied=catalog().recheck(limits()).ack().packet(invocation(82,"a",action));
            blocked("url".equals(action)?"unsafe":"agent-limit",()->denied.agent("",new Tools()));
            check(!denied.output.toString("UTF-8").contains("https://example.invalid"));
        }
        Tools tools=new Tools();
        Wire noAck=catalog().recheck(limits()).packet(invocation(7,"a","inspect"));
        noAck.packet(obj("id",noAck.seq+1,"error",obj()));
        blocked("uncertain",()->noAck.agent("",tools));
        Wire credits=catalog().recheck(limits()).ack().packet(event("account/rateLimits/updated",
            rates(limits().put("credits",credits().put("hasCredits",true))))).packet(invocation(7,"a","inspect"));
        blocked("uncertain",()->credits.agent("",tools));
        Wire stopped=catalog().recheck(limits()).ack().packet(invocation(7,"a","inspect"));
        PhoneCodexProtocol cancelled=new PhoneCodexProtocol(bytes(stopped.input.toString()),stopped.output,
            null,()->{throw new PhoneCodexProtocol.Blocked("cancelled");});
        cancelled.initialize();
        blocked("cancelled",()->cancelled.reply(owner(),BINDING,"",PROMPT,CWD,"","",null,tools));
        check(tools.calls==0);
        Wire bounded=catalog().recheck(limits()).ack();
        for (int i=0;i<25;i++) bounded.packet(invocation(i,"call"+i,"inspect"));
        blocked("agent-limit",()->bounded.agent("",tools));
        check(tools.calls==24);
    }
    private static void models() throws Exception {
        Wire wire=catalog();
        JSONArray rows=wire.server().models(owner());
        check(rows.length()==3 && !rows.toString().contains("private") && !rows.toString().contains("picker-"));
        check("words".equals(rows.getJSONObject(0).getString("id")) && rows.getJSONObject(0).getJSONArray("media").length()==0);
        JSONObject m=rows.getJSONObject(1);
        check(m.getBoolean("default") && "Model multimodal".equals(m.getString("name")));
        check(m.getJSONArray("efforts").toString().equals("[\"medium\",\"high\"]") && "medium".equals(m.getString("defaultEffort")));
        check(m.getJSONArray("media").toString().equals("[\"image\",\"audio\"]"));
        check(rows.getJSONObject(2).getJSONArray("media").toString().equals("[\"image\"]"));
        check(!wire.sent("model/list").getBoolean("includeHidden") && wire.sent("thread/start")==null);
        check(wire.output.toString("UTF-8").contains("\"cursor\":\"next\""));
        for (String[] args:new String[][]{{"unlisted","high"},{"hidden","high"},{"words","other"}}) {
            Wire invalid=catalog();
            blocked("unsupported",()->invalid.server().reply(owner(),BINDING,"",PROMPT,CWD,args[0],args[1],null));
            check(invalid.sent("thread/start")==null && invalid.sent("turn/start")==null);
        }
        Wire denied=catalog().recheck(limits().put("credits",credits().put("hasCredits",true)));
        blocked("credits",()->denied.server().reply(owner(),BINDING,SESSION,PROMPT,CWD,"words","medium",null));
        check(denied.sent("turn/start")==null);
        JSONObject page=obj("data",new JSONArray(),"nextCursor","stuck");
        blocked("unavailable",()->new Wire().prepare().result(page).result(page).server().models(owner()));
    }
    private static void media() throws Exception {
        Path cache=Files.createTempDirectory("codex-attachments");
        Path image=cache.resolve("abcabcabcabcabcabcabcabcabcabcab.jpg");
        Path audio=cache.resolve("abcabcabcabcabcabcabcabcabcabcab.webm");
        Path symlink=cache.resolve("abcabcabcabcabcabcabcabcabcabcac.jpg");
        try {
            Files.write(image,new byte[]{1});
            Files.write(audio,new byte[]{2});
            Files.createSymbolicLink(symlink,image);
            JSONObject photo=obj("name","private-name","type","image","path",image.toString(),"mime","image/jpeg");
            JSONObject voice=obj("name","private-name","type","audio","path",audio.toString(),"mime","audio/webm");
            JSONArray files=new JSONArray().put(photo).put(voice);
            Wire agent=complete(catalog().recheck(limits()).ack().packet(invocation(7,"voice","inspect")));
            agent.mediaRoot=cache.toFile();
            agent.server().reply(owner(),BINDING,"agent:v1:"+SESSION,"",CWD,"multimodal","high",
                new JSONArray().put(voice),new Tools());
            check("localAudio".equals(agent.sent("turn/start").getJSONArray("input").getJSONObject(0).opt("type")));
            check(agent.response(7).getJSONObject("result").getBoolean("success"));
            for (String previous:new String[]{"",SESSION}) {
                Wire wire=catalog().recheck(limits()).ack()
                    .packet(answer(THREAD,"current","final_answer","ok")).packet(done("completed"));
                wire.mediaRoot=cache.toFile();
                boolean fresh=previous.isEmpty();
                JSONObject result=wire.server().reply(owner(),BINDING,previous,fresh?"":PROMPT,CWD,
                    fresh?"":"multimodal",fresh?"":"high",files);
                check("ok".equals(result.getString("text")) && result.getString("session").equals(SESSION));
                JSONObject start=wire.sent(fresh?"thread/start":"thread/resume"), turn=wire.sent("turn/start");
                check("multimodal".equals(start.getString("model")) && "multimodal".equals(turn.getString("model")));
                check((fresh?"medium":"high").equals(turn.opt("effort")));
                JSONArray input=turn.getJSONArray("input");
                int first=fresh?0:1;
                check(input.length()==first+2 && !turn.toString().contains("private-name"));
                check("localImage".equals(input.getJSONObject(first).opt("type"))
                    && image.toString().equals(input.getJSONObject(first).opt("path")));
                check("localAudio".equals(input.getJSONObject(first+1).opt("type"))
                    && audio.toString().equals(input.getJSONObject(first+1).opt("path")));
            }
            for (JSONObject bad:new JSONObject[]{obj("type","audio","path",image.toString()),
                    obj("type","image","path","https://example.invalid/offer.jpg"),
                    obj("type","image","path",symlink.toString()),obj("type","image","path",cache.resolve("..").resolve(image.getFileName()).toString())}) {
                Wire refused=catalog();
                refused.mediaRoot=cache.toFile();
                blocked("invalid",()->refused.server().reply(owner(),BINDING,"",PROMPT,CWD,"","",new JSONArray().put(bad)));
                check(refused.sent("thread/start")==null && refused.sent("turn/start")==null);
            }
            for (String id:new String[]{"words","old"}) {
                Wire refused=catalog();
                refused.mediaRoot=cache.toFile();
                blocked("unsupported",()->refused.server().reply(owner(),BINDING,"",PROMPT,CWD,id,"",files));
                check(refused.sent("turn/start")==null);
            }
        } finally {
            for (Path p:new Path[]{symlink,image,audio,cache}) Files.deleteIfExists(p);
        }
    }
    private static void largeEcho() throws Exception {
        String encoded=new String(new char[2*1024*1024]).replace('\0','A');
        String expected="The text data:audio/webm;base64,xyz is preserved";
        Wire wire=new Wire().prepare().recheck(limits()).ack();
        // Keep the same compact serde_json framing as the App Server.
        for (String mime:new String[]{"audio/webm","image/jpeg"})
            wire.input.append("{\"method\":\"item/completed\",\"params\":{\"threadId\":\"").append(THREAD)
                .append("\",\"turnId\":\"current\",\"item\":{\"type\":\"userMessage\",\"content\":[{\"url\":\"data:")
                .append(mime).append(";base64,").append(encoded).append("\"}]}}}\n");
        wire.packet(answer(THREAD,"current","final_answer",expected)).packet(done("completed"));
        check(expected.equals(wire.reply("").getString("text")));
        Wire excessive=new Wire().prepare().recheck(limits()).ack()
            .packet(answer(THREAD,"current","final_answer",encoded)).packet(done("completed"));
        try { excessive.reply(""); throw new AssertionError("Expected a bounded frame"); }
        catch (EOFException expectedLimit) {}
    }
    private static void transport() throws Exception {
        String secret="local:test", end="\r\nProxy-Authorization: Basic "+
            Base64.getEncoder().encodeToString(secret.getBytes(StandardCharsets.US_ASCII))+"\r\n\r\n";
        for (String host : new String[]{"auth.openai.com","chatgpt.com"}) {
            InputStream input=bytes("CONNECT "+host+":443 HTTP/1.1"+end+"payload");
            check(host.equals(PhoneCodexTunnel.destination(input,secret)) && input.read()=='p');
        }
        String live="CONNECT api.openai.com:443 HTTP/1.1";
        InputStream sideband=bytes(live+end+"payload");
        check("api.openai.com".equals(PhoneCodexTunnel.destination(sideband,secret,true))&&sideband.read()=='p');
        blocked("unsafe",()->PhoneCodexTunnel.destination(bytes(live+end),"wrong",true));
        blocked("unsafe",()->PhoneCodexTunnel.destination(bytes(live+"\r\n\r\n"),secret,true));
        for(String bad:new String[]{"api.openai.com:80","api.openai.com.evil.test:443","api.openai.com@other.test:443",
            "127.0.0.1:443","api.openai.com:443/","apiXopenai.com:443"})
            blocked("unsafe",()->PhoneCodexTunnel.destination(bytes("CONNECT "+bad+" HTTP/1.1"+end),secret,true));
        for (String target : new String[]{"127.0.0.1:443","chatgpt.com:80","chatgpt.com.example.invalid:443",
                "auth.openai.com@other.invalid:443","api.openai.com:443"})
            blocked("unsafe",()->PhoneCodexTunnel.destination(bytes("CONNECT "+target+" HTTP/1.1"+end),secret));
        blocked("unsafe",()->PhoneCodexTunnel.destination(bytes("CONNECT chatgpt.com:443 HTTP/1.1"+end),"mismatch"));
        blocked("unsafe",()->PhoneCodexTunnel.destination(bytes("CONNECT chatgpt.com:443 HTTP/1.1\r\n\r\n"),secret));
    }
    private static JSONObject pcm(String thread,Object data,Object rate,Object channels,Object count)throws Exception {
        return event("thread/realtime/outputAudio/delta",obj("threadId",thread,"audio",obj(
            "data",data,"sampleRate",rate,"numChannels",channels,"samplesPerChannel",count)));
    }
    private static void jerry()throws Exception {
        String sdp="v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n";
        for(String model:new String[]{"","gpt-live-1.1","gpt-live-1.2"}){
            Wire w=new Wire().prepare().recheck(limits())
                .packet(event("thread/realtime/sdp",obj("threadId","other","sdp","WRONG")))
                .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
                .packet(pcm(THREAD,"AAE=",24000,1,1)) // Answer before acceptance.
                .result(obj()).packet(event("thread/realtime/started",obj("threadId",THREAD,"version","v3")))
                .packet(obj("id","forbidden","method","item/tool/call","params",obj()))
                .packet(event("thread/realtime/transcript/delta",obj("threadId",THREAD,"role","user","delta","היי")))
                .packet(event("thread/realtime/transcript/done",obj("threadId","other","role","assistant","text","no")))
                .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text","Meow")))
                .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
            List<String> events=new ArrayList<>();
            w.server().live(owner(),CWD,model,sdp,"",new PhoneCodexProtocol.Live(),(k,v)->events.add(k+v));
            check(events.equals(Arrays.asList("answer"+sdp,"userDeltaהיי","assistantDoneMeow")));
            check(w.response("forbidden").has("error"));
            JSONObject start=w.sent("thread/realtime/start");
            check(start.optString("version").equals("v3")&&start.getString("outputModality").equals("audio")
                && start.optString("model").equals(model.equals("gpt-live-1.1")?"gpt-live-1.1-codex":model)&&model.isEmpty()!=start.has("model")
                && start.getJSONObject("transport").getString("sdp").equals(sdp)
                && start.getJSONObject("transport").getString("type").equals("webrtc")
                && !start.getBoolean("includeStartupContext")&&!start.getBoolean("flushTranscriptTailOnSessionEnd")
                && !start.getBoolean("clientManagedHandoffs")&&start.getJSONArray("initialItems").length()==1
                && start.getString("prompt").contains("ג׳רי")&&start.getString("prompt").equals(start.getJSONArray("initialItems").getJSONObject(0).getString("text")));
            check(w.sent("thread/start").getBoolean("ephemeral")&&!w.sent("thread/start").has("dynamicTools")
                &&w.sent("thread/realtime/stop").getString("threadId").equals(THREAD));
            check(!w.output.toString("UTF-8").contains("turn/start"));
        }
        // Only completed pairs enter a renewed ephemeral session. No pending
        // question, audio, tool ticket, startup context or replay operation.
        PhoneCodexProtocol.Live first=new PhoneCodexProtocol.Live();
        Wire previous=new Wire().prepare().recheck(limits()).result(obj())
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)));
        for(int i=0;i<6;i++){
            previous.packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","user","text","שאלה "+i)))
                .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text","Answer "+i)));
        }
        previous.packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","user","text","unsent")))
            .packet(event("thread/realtime/error",obj("threadId",THREAD,"code","session_expired")));
        blocked("live-link",()->previous.server().live(owner(),CWD,"gpt-live-1.1",sdp,"",first,(k,v)->{}));
        PhoneCodexProtocol.Live followed=new PhoneCodexProtocol.Live();
        followed.continueFrom(first);
        check(followed.reserveReplay()==null);
        Wire next=new Wire().prepare().recheck(limits()).result(obj())
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        next.server().live(owner(),CWD,"gpt-live-1.1",sdp,"",followed,(k,v)->{});
        JSONArray history=next.sent("thread/realtime/start").getJSONArray("initialItems");
        check(history.length()==8&&"שאלה 3".equals(history.getJSONObject(2).getString("text"))
            &&"Answer 5".equals(history.getJSONObject(7).getString("text"))
            &&"assistant".equals(history.getJSONObject(7).getString("role")));
        check(!next.output.toString("UTF-8").contains("unsent")&&!next.output.toString("UTF-8").contains("appendSpeech"));

        // A single key-only recovery request can only repeat the most recent
        // complete reply, verbatim. An echo must not generate another recovery.
        String exact="  מיאו!\nMeow 😺  ";
        PhoneCodexProtocol.Live live=new PhoneCodexProtocol.Live();
        Wire speech=new Wire().prepare().recheck(limits())
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text","early")))
            .result(obj())
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text","early")))
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(event("thread/realtime/transcript/done",obj("threadId",OTHER,"role","assistant","text","other")))
            .packet(event("thread/realtime/transcript/delta",obj("threadId",THREAD,"role","assistant","delta","part")))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text",String.join("",Collections.nCopies(1601,"x")))))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text","prior")))
            .packet(event("thread/realtime/transcript/delta",obj("threadId",THREAD,"role","user","delta","new")))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","user","text","private")))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text",exact)))
            .packet(obj("id",Integer.MAX_VALUE-1,"error",obj("message","PRIVATE")))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text","echo")))
            .packet(event("thread/realtime/transcript/delta",obj("threadId",THREAD,"role","user","delta","again")))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text","late")))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        Object[] ticket={null};
        boolean[] rejectedSpeech={false};
        speech.server().live(owner(),CWD,"",sdp,"",live,(k,v)->{
            if(k.equals("replayRejected")){check(v.isEmpty()&&!rejectedSpeech[0]);rejectedSpeech[0]=true;}
            else if(v.equals("prior")||v.equals("late")){
                ticket[0]=live.reserveReplay();
                check(ticket[0]!=null&&live.reserveReplay()==null);
            }else if(v.equals(exact)){
                Object current=live.reserveReplay();
                check(current!=null&&!live.replay(ticket[0])&&live.replay(current));
                check(!live.replay(current)&&live.reserveReplay()==null);
            }else{
                check(live.reserveReplay()==null);
                if(k.equals("userDelta"))check(!live.replay(ticket[0]));
            }
        });
        check(!live.announceLab(true));
        check(rejectedSpeech[0]&&live.stopped()&&live.reserveReplay()==null&&!live.replay(ticket[0]));
        JSONObject repeated=speech.sent("thread/realtime/appendSpeech");
        check(repeated.length()==2&&THREAD.equals(repeated.getString("threadId"))&&exact.equals(repeated.getString("text")));
        check(speech.output.toString("UTF-8").split("thread/realtime/appendSpeech",-1).length==2);
        String full=Base64.getEncoder().encodeToString(new byte[48000]);
        Wire audio=new Wire().prepare().recheck(limits()).result(obj())
            .packet(pcm(THREAD,"AAE=",24000,1,1)) // Accepted before answer.
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(pcm(OTHER,"AAE=",24000,1,1))
            .packet(pcm(THREAD,"AAE=",48000,1,1))
            .packet(pcm(THREAD,"AAE=","24000",1,1))
            .packet(pcm(THREAD,"AAE=",24000,2,1))
            .packet(pcm(THREAD,"AAE=",24000,1,2))
            .packet(event("thread/realtime/outputAudio/delta",obj("threadId",THREAD,"audio","AAE=")));
        for(Object invalid:new Object[]{"","AA==","AAE","AAH=","__8=","!!==",42,full+"AAE="})
            audio.packet(pcm(THREAD,invalid,24000,1,null));
        audio.packet(pcm(THREAD,"AAE=",24000,1,1))
            .packet(pcm(THREAD,"//8=",24000,1,JSONObject.NULL))
            .packet(pcm(THREAD,full,24000,1,null))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        List<String> received=new ArrayList<>();
        audio.server().live(owner(),CWD,"",sdp,"",new PhoneCodexProtocol.Live(),(k,v)->received.add(k+v));
        check(received.equals(Arrays.asList("answer"+sdp,"pcmAAE=","pcm//8=","pcm"+full)));
        PhoneCodexProtocol.LiveSink none=(k,v)->{throw new AssertionError();};
        PhoneCodexProtocol.Live st=new PhoneCodexProtocol.Live();
        blocked("invalid",()->new Wire().init().server().live(owner(),CWD,"other",sdp,"",st,none));
        blocked("invalid",()->new Wire().init().server().live(owner(),CWD,"",sdp+"m=video 9\r\n","",st,none));
        blocked("invalid",()->new Wire().init().server().live(owner(),CWD,"",sdp,"inject",st,none));
        blocked("account",()->new Wire().prepare().server().live("other",CWD,"",sdp,"",st,none));
        Wire rejected=new Wire().prepare().recheck(limits());
        rejected.packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(obj("id",++rejected.seq,"error",obj("code",-1)));
        blocked("live-start",()->rejected.server().live(owner(),CWD,"gpt-live-1.2",sdp,"",st,none));
        check(rejected.output.toString("UTF-8").split("thread/realtime/start",-1).length==2);
        check("live-model".equals(PhoneCodexProtocol.liveFailure(obj("code","model_not_found"),"live-start")));
        check("limit".equals(PhoneCodexProtocol.liveFailure(obj("message","rate limit exceeded"),"live-start")));
        for(String model:new String[]{"","gpt-live-1.1","gpt-live-1.2"}){
            Wire broken=new Wire().prepare().recheck(limits()).result(obj())
                .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
                .packet(event("thread/realtime/error",obj("threadId",THREAD,"message","sideband connection failed PRIVATE")));
            blocked("live-link",()->broken.server().live(owner(),CWD,model,sdp,"",new PhoneCodexProtocol.Live(),
                (k,v)->check("answer".equals(k)&&sdp.equals(v))));
            check(broken.sent("thread/realtime/stop").getString("threadId").equals(THREAD));
        }
        st.cancel();
        blocked("cancelled",()->new Wire().init().server().live(owner(),CWD,"",sdp,"",st,none));
    }
    private static final String EXEC="00000000-0000-4000-8000-000000000002";
    private static JSONObject executor()throws Exception{
        return obj("thread",obj("id",EXEC),"approvalPolicy","never","modelProvider","openai",
            "isolatedDynamicTools",true,"sandbox",obj("type","readOnly","networkAccess",false));
    }
    private static JSONObject handoff(String ref,String text)throws Exception{
        return event("thread/realtime/itemAdded",obj("threadId",THREAD,"item",obj(
            "type","handoff_request","handoff_id",ref,"input_transcript",text,"active_transcript","private")));
    }
    private static JSONObject emoji(String id,String name,Object value)throws Exception {
        return event("item/tool/call",obj("threadId",EXEC,"turnId","dev-turn","tool",name,
            "callId","call-"+id,"arguments",obj("emoji",value))).put("id",id);
    }
    private static void handoffLength()throws Exception {
        String sdp="v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n";
        String prefix="Ask the Lab בדיקה ",tail=" סיום";
        for(boolean extended:new boolean[]{false,true}){
            int limit=extended?1600:400;
            String text=prefix+String.join("",Collections.nCopies(limit-prefix.length()-tail.length(),"🌟"))+tail;
            List<String> seen=new ArrayList<>();
            PhoneCodexProtocol.DevEmoji host=new PhoneCodexProtocol.DevEmoji(){
                public boolean show(String tool,String value){seen.add(tool+value);return true;}
                public boolean pairedReplies(){return true;}
                public boolean longHandoff(){return extended;}
            };
            Wire direct=new Wire().prepare().recheck(limits()).result(obj())
                .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
                .packet(handoff("too-long",text+"!")).packet(handoff("too-long",prefix+"short"))
                .packet(handoff("beyond",String.join("",Collections.nCopies(3300,"x"))))
                .packet(handoff("empty","  "))
                .packet(handoff("direct",text)).packet(handoff("direct",text))
                .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
            PhoneCodexProtocol.LiveSink sink=(k,v)->{if("tool-status".equals(k)||"live-request".equals(k))seen.add(v);};
            direct.server().live(owner(),CWD,"gpt-live-1.1",sdp,null,new PhoneCodexProtocol.Live(),sink,host);
            check(seen.equals(Arrays.asList("too-long","too-long","invalid",text))&&direct.nth("thread/start",2)==null);
            seen.clear();
            Wire tools=new Wire().prepare().recheck(limits()).result(obj())
                .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
                .packet(handoff("mixed","show a leaf here and ask the Lab to review the story"))
                .result(executor()).result(obj("turn",obj("id","dev-turn")));
            for(String id:new String[]{"ok","oversize"}){
                JSONObject args=obj("agent","genie","message","ok".equals(id)?text:text+"!");
                Object payload=extended?args.toString().replace("🌟","\\ud83c\\udf1f"):args;
                tools.packet(event("item/tool/call",obj("threadId",EXEC,"turnId","dev-turn","tool","send_to_agent",
                    "callId","call-"+id,"arguments",payload)).put("id",id));
            }
            tools.packet(event("thread/realtime/closed",obj("threadId",THREAD)));
            tools.server().live(owner(),CWD,"gpt-live-1.1",sdp,null,new PhoneCodexProtocol.Live(),sink,host);
            check(seen.equals(Arrays.asList("send_to_agent"+text,"too-long")));
            check(!tools.response("oversize").getJSONObject("result").getBoolean("success"));
            check(tools.nth("thread/start",2).getJSONArray("dynamicTools").getJSONObject(4)
                .getJSONObject("inputSchema").getJSONObject("properties").getJSONObject("message").getInt("maxLength")==limit);
        }
    }
    private static void development()throws Exception {
        String sdp="v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n";
        String live="live_emoji",lab="lab_emoji",model="gpt-live-1.1";
        JSONObject handoff=obj("threadId",THREAD,"item",obj("type","turnInputAccepted","handoff_id","ref",
            "mode","start","input","בדיקת מעבדה"));
        JSONObject turn=obj("threadId",EXEC,"turn",obj("id","dev-turn"));
        String spoken=emoji("spoof",lab,"👀").toString();
        JSONObject request=obj("threadId",THREAD,"item",obj("type","handoff_request","handoff_id","handoff-a",
            "input_transcript","תציג פה לב ותבקש מהמעבדה להציג כוכב","active_transcript","excluded details"));
        Wire w=new Wire().prepare().recheck(limits())
            .packet(emoji("early",lab,"🚀")).result(obj())
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(event("thread/realtime/started",obj("threadId",THREAD,"version","v3")))
            .packet(event("thread/realtime/transcript/delta",obj("threadId",THREAD,"role","user","delta","תציג")))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","user","text","תציג חתול")))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text",spoken)))
            .packet(event("thread/realtime/itemAdded",obj("threadId",THREAD,"realtimeSessionId","wrong","item",request.getJSONObject("item"))))
            .packet(event("thread/realtime/itemAdded",request))
            .packet(event("thread/realtime/itemAdded",request))
            .result(executor())
            .packet(event("thread/realtime/item/started",handoff))
            .packet(obj("id",Integer.MAX_VALUE-1,"result",obj()))
            .packet(obj("id",Integer.MAX_VALUE-1,"error",obj()))
            .packet(event("thread/realtime/item/completed",handoff))
            .packet(event("thread/realtime/item/started",obj("threadId","other","item",handoff.getJSONObject("item"))))
            .packet(emoji("idle",live,"🐱"))
            .result(obj("turn",obj("id","dev-turn")))
            .packet(event("turn/started",obj("threadId",THREAD,"turn",obj("id","not-executor"))))
            .packet(event("thread/realtime/item/completed",obj("threadId",THREAD,"item",
                obj("type","turnInputAccepted","mode","steer","handoffId","second","turnId","dev-turn","input","test"))))
            .packet(event("item/tool/call",obj("threadId",EXEC,"turnId","dev-turn","tool",live,"callId","heart-one",
                "arguments",obj("emoji","❤️").toString())).put("id","heart1"))
            .packet(emoji("heart2",lab,"❤")).packet(event("turn/started",turn))
            .packet(event("item/tool/call",obj("threadId",EXEC,"turnId","dev-turn","tool","display_text","callId","text-1",
                "arguments",obj("text","שלום"))).put("id","show"))
            .packet(event("item/tool/call",obj("threadId",EXEC,"turnId","dev-turn","tool","hang_up","callId","bad-end",
                "arguments",obj("message","unknown"))).put("id","bad-end"))
            .packet(event("item/tool/call",obj("threadId",EXEC,"turnId","dev-turn","tool","send_to_agent",
                "callId","delegate-1","arguments",obj("agent","genie","message","בדיקת מעבדה"))).put("id","delegate"))
            .packet(emoji("cat",live,"🐱\ufe0f")).packet(emoji("rocket",lab,"🚀"))
            .packet(emoji("replay",lab,"👀").put("id","cat"))
            .packet(emoji("rocket",live,"👀").put("id","duplicate"))
            .packet(emoji("denied",lab,"🔒")).packet(emoji("unknown","shell","☀"))
            .packet(emoji("malformed",live,"♥♥")).packet(emoji("text",live,"A"))
            .packet(emoji("type",live,123)).packet(emoji("modifier",lab,"👍🏾"))
            .packet(emoji("empty",live,"")).packet(emoji("combining",live,"☀\ufe0f\ufe0f"));
        for(String k:new String[]{"threadId","turnId","namespace","extra"}){
            JSONObject bad=emoji(k,lab,"👀"),p=bad.getJSONObject("params");
            if("extra".equals(k))p.getJSONObject("arguments").put("message","private");
            else p.put(k,"unrelated");
            w.packet(bad);
        }
        w.packet(event("item/tool/call",obj("threadId",EXEC,"turnId","dev-turn","tool","hang_up","callId","end",
                "arguments",obj())).put("id","hangup"))
            .packet(event("turn/completed",turn)).packet(event("turn/started",turn)).packet(emoji("late",live,"👀"))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        List<String> events=new ArrayList<>();
        PhoneCodexProtocol.DevEmoji host=new PhoneCodexProtocol.DevEmoji(){
            public boolean show(String tool,String value){events.add(tool+value);return !"🔒".equals(value);}
            public boolean pairedReplies(){return true;}
        };
        List<String> failures=new ArrayList<>();
        PhoneCodexProtocol.Live session=new PhoneCodexProtocol.Live();
        PhoneCodexProtocol.LiveSink sink=(k,v)->{
            if("tool-status".equals(k)){failures.add(v);return;}
            events.add(k+v);
            if("handoff".equals(k)&&"start".equals(v))check(session.labAnswer("הגיע אליי"));
        };
        w.server().live(owner(),CWD,model,sdp,null,session,sink,host);
        String announced=w.sent("thread/realtime/appendSpeech").getString("text");
        check(!session.labAnswer("late")&&announced.contains("המעבדה ענתה")&&announced.endsWith(JSONObject.quote("הגיע אליי")));
        check(events.equals(Arrays.asList("answer"+sdp,"userDeltaתציג","userDoneתציג חתול","assistantDone"+spoken,
            "handoffstart","lab-speechaccepted",live+"❤",lab+"❤","display_textשלום","send_to_agentבדיקת מעבדה",live+"🐱",lab+"🚀",lab+"🔒","hang_up")));
        JSONObject start=w.sent("thread/start"),voice=w.sent("thread/realtime/start");
        check(start.getBoolean("ephemeral")&&start.getJSONArray("environments").length()==0);
        check("gpt-live-1.1-codex".equals(voice.getString("model"))&&!voice.getBoolean("includeStartupContext")
            &&!voice.getBoolean("flushTranscriptTailOnSessionEnd")&&!voice.has("tools"));
        String context=voice.getJSONArray("initialItems").getJSONObject(0).getString("text");
        check(!voice.has("prompt")&&context.contains("Genie Live")&&context.contains("separate Codex development agent")
            &&context.contains("Speak aloud")&&context.contains("המוח"));
        check(voice.getString("voiceSessionId").equals(voice.getString("realtimeSessionId")));
        check(!context.contains("ג׳רי")&&EXEC.equals(w.sent("turn/start").opt("threadId"))&&w.sent("thread/resume")==null);
        check(voice.getBoolean("clientManagedHandoffs"));
        check(!start.has("isolatedDynamicTools")&&!start.has("baseInstructions"));
        check(!start.has("dynamicTools"));
        JSONObject isolated=w.nth("thread/start",2);
        check(isolated.getBoolean("isolatedDynamicTools")&&isolated.getBoolean("ephemeral"));
        JSONArray specs=isolated.getJSONArray("dynamicTools");
        check(failures.contains("unavailable")&&failures.contains("invalid"));
        check(!w.response("bad-end").getJSONObject("result").getBoolean("success"));
        for(String code:new String[]{"heart1","heart2","delegate","show","hangup"})
            check(w.response(code).getJSONObject("result").getBoolean("success"));
        check(!voice.getString("realtimeStartInstructions").contains("live_emoji"));
        check(!isolated.getString("developerInstructions").equals(context)&&
            isolated.getString("developerInstructions").contains("live_emoji")&&"commentary".equals(voice.getString("codexResponseHandoffMode")));
        check(specs.length()==5&&live.equals(specs.getJSONObject(0).getString("name"))&&lab.equals(specs.getJSONObject(3).getString("name")));
        for(int i:new int[]{0,3}){
            JSONObject spec=specs.getJSONObject(i),schema=spec.getJSONObject("inputSchema");
            check("function".equals(spec.getString("type"))&&!schema.getBoolean("additionalProperties")
                &&schema.getJSONObject("properties").length()==1&&"emoji".equals(schema.getJSONArray("required").getString(0)));
        }
        check(w.response("cat").getJSONObject("result").getBoolean("success"));
        check(w.response("rocket").getJSONObject("result").getBoolean("success")&&w.response("rocket").toString().contains("pending"));
        for(String id:new String[]{"early","idle","unknown","duplicate","threadId","turnId","namespace","late"})
            check(w.response(id).has("error"));
        for(String id:new String[]{"extra","malformed","text","modifier","type","denied","empty","combining"})
            check(!w.response(id).getJSONObject("result").getBoolean("success"));
        check(!w.output.toString("UTF-8").contains("private"));
        for(String invalid:new String[]{"gpt-live-1.2",""})
            blocked("invalid",()->new Wire().init().server().live(owner(),CWD,invalid,sdp,null,new PhoneCodexProtocol.Live(),sink,host));
        blocked("invalid",()->new Wire().init().server().live(owner(),CWD,model,sdp,"",new PhoneCodexProtocol.Live(),sink,host));
        for(String local:new String[]{"show a heart","show the word lab","never ask the lab","do not send to the lab",
                "תציגי לב סגול","לא להעביר למעבדה","תבקשי ממני להראות לב","תציגי את המילה מעבדה",
                "delegate this to someone else","תעשי דלגציה לדנה","אל תעשי דלגציה","did you ask the lab","ask the lab for a change, never mind","תשאלי את המעבדה בעצם לא",
                "איך אפשר לבקש מהמעבדה עזרה","רק כאן בלי המעבדה","אל תשאלי את המעבדה","לא לשלוח למעבדה","תציגי לב","תגידי לו שזה עבד","show this quote: “ask the lab”"}){
            check(!PhoneCodexProtocol.labIntent(local));
        }
        for(String remote:new String[]{"ask the lab for a heart","tell the brain about the bug",
                "תבקשי מהמעבדה להציג לב","תגיד למעבדה תודה","תעבירי למוח בקשה","תשאלי את המעבדה מה לא הסתיים",
                "תעשי דלגציה לתקן את החיפוש","תעבירי למעבדה לתקן בלי לשנות את הצבע","תשלחי אל המעבדה שאלה",
                "delegate this task","send this to the Lab for review","תעשה דלגציה למעבדה","תבדקי מול המעבדה אם יש עדכון","delegate to the lab to review this feature"}){
            if(!PhoneCodexProtocol.labIntent(remote)||!PhoneCodexProtocol.directLab(remote))throw new AssertionError(remote);
        }
        String split="אתה יכול לב קש מהמע בדה שתבדוק את החיפוש?";
        String greeting="היי, אה... מעבדה, את שם?";
        String update="שלום, אה… אפשר בבקשה לבקש מהמע בדה עדכון על ההתקנה?";
        String repair="לא! לא עשית את זה נכון. המע בדה צריכה לתקן את הטבלה.";
        for(String remote:new String[]{update,repair,"שהמעבדה תעדכן אותנו לגבי הגרף",
                "היי, אני אשמח בבקשה שהמע בדה תעדכן אותי על הגיבוי",
                "שלום, אה... אשמח בבקשה לבקש מהמעבדה עדכון על ייבוא",
                "אה... שהמעבדה תעדכן אותי","היי, בבקשה תבקשי מהמעבדה בדיקת חיבור",
                "היי מעבדה, תעדכנו אותי לגבי החשבון","מעבדה, תעדכני אותנו על המיקום",
                "שלום מעבדה, את שומעת אותנו?","אה… מעבדה, את שומעת אותי?",
                "הלו, אממ, מעבדה תבדקי את הקישור",
                "שלום... אה... תוכלי בבקשה לבקש מהמעבדה לבדוק את הגיבוי?",
                "לא, המעבדה צריכה לבדוק את הייצוא",greeting,"היי מעבדה, אתם שומעים אותי עכשיו?","מעבדה את שם",
                "מעבדה, שומעת אותנו?","הלו מעבדה שומעים אותי",
                "המעבדה, תוכלי לבדוק את התפריט?","מעבדה, תציגי בבקשה ריבוע","שלום מעבדה מה מצב הבדיקה",
                "Hello Lab, can you hear us?","Lab, please check the menu","Lab, are you there?",
                split,"את יכולה לבקש מהמעבדה שתציג עיגול?",
                "תוכל בבקשה לבקש מהמעבדה משוב","תוכלי לשאול את המעבדה מתי הבדיקה תסתיים",
                "את יכולה לב קש מהמעבדה קיצור","תוכלי לבקש בבקשה מהמע בדה לבדוק חיפוש",
                "אפשר לבקש מהמעבדה לבדוק את הגלילה","בבקשה תוכל להעביר למעבדה דיווח על התפריט",
                "אתה יכול להגיד למוח תודה","לא, המעבדה צריכה להציג משולש"}){
            if(!PhoneCodexProtocol.labIntent(remote)||!PhoneCodexProtocol.directLab(remote))throw new AssertionError(remote);
        }
        for(String local:new String[]{"שמעתי שהמעבדה תעדכן אותי","היא אמרה שהמעבדה תעדכן אותנו",
                "אני לא רוצה שהמעבדה תעדכן אותי","שלום אם אפשר שהמעבדה תעדכן אותי מה יקרה",
                "תראי את המילים שהמעבדה תעדכן אותי","לא, לא עשית את זה נכון, לא המעבדה צריכה לבדוק את הדוח",
                "לא, לא עשית את זה נכון, המע בדה צריכה לתקן את הדוח אבל אל תשלחי",
                "לא, לא עשית את זה נכון, המעבדה לא צריכה לבדוק דבר",
                "היי המעבדה תעדכן אותי מחר","שלום, שהמעבדה תעדכן אותי בעצם לא",
                "היי, לא לבקש מהמעבדה דיווח","היי, אפשר לבקש מהמעבדה בדיקה רק כאן",
                "היי, אפשר לבקש מהמעבדה לבדוק? אל תעבירי","היי, ״שהמעבדה תעדכן אותי״",
                "היי, לא, המעבדה צריכה לבדוק את התפריט במקום הטלפון","מעבדה","שלום מעבדה","היי, מעבדה!","המעבדה שומעת אותי?",
                "המעבדה תבדוק את הדוגמה מחר","המעבדה תציג את התוצאות","the Lab check was completed","Lab check passed",
                "מעבדה, אל תשלחי כלום","מעבדה תציגי עיגול בעצם לא","מעבדה, תבדקי את זה רק כאן",
                "המעבדה אמרה לשאול את המעבדה מחר","המעבדה שאלה אם שמעת אותנו","מעבדה, את שומעת אותנו, שאלתי קודם",
                "היי, מעבדה, ״תבדקי מחר״","מה אם מעבדה תציג ריבוע","תכתוב היי מעבדה את שם",
                "היי אה מעבדה","היי, אה, מעבדה, אל תשלחי","היי, אה, מעבדה, תבדקי את זה רק כאן",
                "היי, אה, ״מעבדה את שם״","היי, אם מעבדה תענה, מה יקרה?",
                "אה, המעבדה אמרה לבדוק את הקישור","אה, תציגי לי אימוג׳י בעצמך",
                "hi Lab","the Lab","the Lab said to ask the Lab","Lab, please check this, never mind",
                "Lab, can you hear us, I asked yesterday","Lab, ‘can you hear me?’","hey Lab do not respond",
                "את יכולה להציג לב","אתה יכול לבקש ממני עזרה במעבדה",
                "אתה יכול להסביר איך לבקש מהמעבדה עזרה","אם תוכל לבקש מהמעבדה משהו מה תבחר",
                "תוכלי לא לבקש מהמעבדה בדיקה","את יכולה לבקש מהמעבדה בדיקה בעצם לא",
                "אתה יכול לב קש מהמע בדה עזרה בלי להעביר","את יכולה לבקש מהמעבדה",
                "את יכולה לבקש מהמעבדה להציג סמל רק כאן","אפשר לבקש מהמעבדה לבדוק אבל אל תשלח",
                "אתה יכול לבקש מהמעבדות ציוד","תציגי את המילים אתה יכול לב קש מהמע בדה עזרה",
                "את יכולה לבקש מהמעבדה ״לבדוק״","לא המעבדה צריכה להציג ריבוע",
                "לא, המעבדה צריכה להציג ריבוע בעצם לא","לא, המעבדה צריכה להציג ריבוע אלא הטלפון"}){
            if(PhoneCodexProtocol.labIntent(local)||PhoneCodexProtocol.directLab(local))throw new AssertionError(local);
        }
        for(String mixed:new String[]{"אני רוצה שהמעבדה תבדוק את הגרף","תציגי ריבוע ושהמעבדה תעדכן אותי על הגרף",
                "שהמעבדה תעדכן אותנו וגם תציגי פה כוכב","את יכולה להציג כאן עיגול ולבקש מהמעבדה להציג ריבוע",
                "תוכל לבקש מהמעבדה ריבוע ולהציג כאן עיגול"}){
            check(PhoneCodexProtocol.labIntent(mixed)&&!PhoneCodexProtocol.directLab(mixed));
        }
        for(String mention:new String[]{"שלום מעבדה","המעבדה אמרה לבדוק את התפריט","the Lab","Hey lab, I asked for help",
                "היי, אה… מעבדה","אממ, המעבדה אמרה לבדוק את התפריט"})
            check(!PhoneCodexProtocol.fallbackAllowed(mention));
        // Captions, even with a complete address, cannot start a task. Only the
        // unique typed handoff forwards the original request, never its context.
        events.clear();
        Wire polite=new Wire().prepare().recheck(limits()).result(obj())
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(event("thread/realtime/transcript/delta",obj("threadId",THREAD,"role","user","delta",split)))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","user","text",split)))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text",split)))
            .packet(handoff("ask",split)).packet(handoff("ask",split))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","user","text",greeting)))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text",greeting)))
            .packet(handoff("check",greeting)).packet(handoff("check",greeting))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text",repair)))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","user","text",update)))
            .packet(handoff("update",update)).packet(handoff("update",update))
            .packet(handoff("repair",repair)).packet(handoff("repair",repair))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        polite.server().live(owner(),CWD,model,sdp,null,new PhoneCodexProtocol.Live(),(k,v)->{
            if("live-request".equals(k)||"handoff".equals(k))events.add(k+v);
        },host);
        check(events.equals(Arrays.asList("live-request"+split,"live-request"+greeting,
            "live-request"+update,"live-request"+repair))&&polite.nth("thread/start",2)==null);
        events.clear();
        Wire local=new Wire().prepare().recheck(limits()).result(obj());
        int cleanupId=local.seq+3; // executor, turn, unsubscribe
        local
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(handoff("one","show a purple heart here")).packet(handoff("one","ask the lab"))
            .result(executor()).result(obj("turn",obj("id","dev-turn")))
            .packet(emoji("forbidden",lab,"🌸")).packet(emoji("purple",live,"💜"))
            .packet(event("turn/completed",turn))
            // A late failure unsubscribing the tool thread cannot be
            // mistaken for a failed start of the running voice thread.
            .packet(obj("id",cleanupId,"error",obj("code",-32602)))
            .packet(handoff("two","ask the lab for a yellow heart"))
            .packet(emoji("expired",live,"🌸"))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        local.server().live(owner(),CWD,model,sdp,null,new PhoneCodexProtocol.Live(),(k,v)->{
            if("live-request".equals(k))events.add(k+v);
        },host);
        check(events.equals(Arrays.asList(live+"💜","live-requestask the lab for a yellow heart")));
        check(local.output.toString("UTF-8").contains("\"thread/unsubscribe\""));
        check(local.response("forbidden").has("error")&&local.response("expired").has("error"));
        check(local.nth("thread/start",2).getJSONArray("dynamicTools").length()==3);
        check(local.nth("thread/start",3)==null&&!local.output.toString("UTF-8").contains("private"));
        events.clear();
        // A successful but actionless turn can be repaired once in the same
        // isolated thread. A tool attempt, failure or interruption never retries.
        for(String scenario:new String[]{"repair","empty","interrupted","rejected","error","stale"}){
            events.clear();failures.clear();
            String completed="interrupted".equals(scenario)?"interrupted":"error".equals(scenario)?"failed":"completed";
            Wire proof=new Wire().prepare().recheck(limits()).result(obj())
                .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
                .packet(handoff("gesture","show a star")).result(executor()).result(obj("turn",obj("id","dev-turn")));
            if("rejected".equals(scenario))proof.packet(emoji("bad",lab,"🌟"));
            proof.packet(event("turn/completed",obj("threadId",EXEC,"turn",obj("id","dev-turn","status",completed))));
            boolean again=Arrays.asList("repair","empty","stale").contains(scenario);
            if(again){
                proof.result(obj("turn",obj("id","recheck")));
                if(!"empty".equals(scenario)){
                    JSONObject retry=emoji("once",live,"🌟");
                    if(!"stale".equals(scenario))retry.getJSONObject("params").put("turnId","recheck");
                    proof.packet(retry);
                }
                proof.packet(event("turn/completed",obj("threadId",EXEC,"turn",obj("id","recheck","status","completed"))));
            }
            proof.packet(event("thread/realtime/closed",obj("threadId",THREAD)));
            proof.server().live(owner(),CWD,model,sdp,null,new PhoneCodexProtocol.Live(),(k,v)->{
                if("tool-status".equals(k))failures.add(v);
            },host);
            check((proof.nth("turn/start",2)!=null)==again&&proof.nth("turn/start",3)==null);
            check(proof.nth("thread/start",3)==null&&proof.nth("thread/start",2).getJSONArray("dynamicTools").length()==3);
            check("repair".equals(scenario)?events.equals(Arrays.asList(live+"🌟")):events.isEmpty());
            check(failures.contains("checking")==again);
            check(failures.contains("no-action")=="empty".equals(scenario));
            check(failures.contains("unavailable")=="error".equals(scenario));
            check(failures.contains("invalid")==Arrays.asList("rejected","stale").contains(scenario));
        }
        events.clear();
        Wire followup=new Wire().prepare().recheck(limits()).result(obj())
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(handoff("first","show a blue circle")).result(executor()).result(obj("turn",obj("id","dev-turn")))
            .packet(emoji("blue",live,"🔵")).packet(emoji("rejected",live,"🔒"))
            .packet(event("turn/completed",turn)).result(obj())
            .packet(handoff("follow","a new color"))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        followup.server().live(owner(),CWD,model,sdp,null,new PhoneCodexProtocol.Live(),(k,v)->{},host);
        String prompt=followup.nth("thread/start",3).getString("developerInstructions");
        check(prompt.contains("🔵")&&!prompt.contains("🔒")&&!prompt.contains("show a blue circle"));
        check(followup.nth("thread/start",3).getJSONArray("dynamicTools").length()==3);
        events.clear();
        for(String deny:new String[]{"do not delegate this","אל תעבירי כלום","show an emoji","תציגי לב","עוד צבע","local only","never mind"})
            check(!PhoneCodexProtocol.fallbackAllowed(deny));
        PhoneCodexProtocol.DevEmoji automatic=new PhoneCodexProtocol.DevEmoji(){
            public boolean pairedReplies(){return true;}
            public boolean autoLab(){return true;}
            public boolean show(String tool,String text){events.add(tool+" "+text);return true;}
        };
        // Even in auto-forward mode a local status uses only the active voice thread.
        events.clear();
        DevObservation policy=new DevObservation();
        DevObservation.Fact fact=policy.record("delay","calls",100);
        PhoneCodexProtocol.Live watch=new PhoneCodexProtocol.Live();
        Wire statusWire=new Wire().prepare().recheck(limits()).result(obj())
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text","תצוגת השיחות מתעכבת")))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        statusWire.server().live(owner(),CWD,model,sdp,null,watch,(k,v)->{
            if("assistantDone".equals(k)&&policy.announce(fact,100,true))check(watch.speakResult(fact.status(),false));
        },automatic);
        String statusText=statusWire.sent("thread/realtime/appendSpeech").getString("text");
        check(statusText.contains("Do not take further action or delegate")&&statusText.endsWith(JSONObject.quote(fact.status())));
        check(!statusWire.output.toString("UTF-8").contains("turn/start")&&events.isEmpty());
        check(!watch.speakResult(fact.status(),false));
        for(boolean optIn:new boolean[]{false,true}){
            events.clear();
            Wire auto=new Wire().prepare().recheck(limits()).result(obj())
                .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
                .packet(handoff("build","fix the search layout")).result(executor()).result(obj("turn",obj("id","dev-turn")))
                .packet(emoji("remote-icon",lab,"🌸"));
            for(int i=0;i<2;i++)auto.packet(event("item/tool/call",obj("threadId",EXEC,"turnId","dev-turn","tool","send_to_agent",
                "callId","auto-"+i,"arguments",obj("agent","genie","message","fix search"))).put("id","auto-"+i));
            auto.packet(event("thread/realtime/closed",obj("threadId",THREAD)));
            auto.server().live(owner(),CWD,model,sdp,null,new PhoneCodexProtocol.Live(),(k,v)->{},optIn?automatic:host);
            check(auto.nth("thread/start",2).getJSONArray("dynamicTools").length()==(optIn?4:3));
            check(auto.response("remote-icon").has("error"));
            check(optIn?events.equals(Arrays.asList("send_to_agent fix search")):events.isEmpty());
        }
        events.clear();
        Wire stale=new Wire().prepare().recheck(limits()).result(obj())
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(handoff("one","show a flower")).packet(handoff("two","show a cat"))
            .result(executor()).result(executor().put("isolatedDynamicTools",false))
            .packet(emoji("stale",live,"🌸"))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        stale.server().live(owner(),CWD,model,sdp,null,new PhoneCodexProtocol.Live(),(k,v)->{},host);
        check(events.isEmpty()&&stale.sent("turn/start")==null&&stale.response("stale").has("error"));
        Wire failed=new Wire().prepare().recheck(limits());
        failed.packet(obj("id",failed.seq+1,"error",obj("code","model_not_found")));
        blocked("live-model",()->failed.server().live(owner(),CWD,model,sdp,null,new PhoneCodexProtocol.Live(),sink,host));
        check(failed.output.toString("UTF-8").split("thread/realtime/start",-1).length==2);
    }
    private static void magicLine()throws Exception {
        MagicRelay route=new MagicRelay();
        route.note("userDelta","Synthetic",1);
        route.note("userDone","Synthetic final",2);
        route.note("assistantDone","Synthetic answer",3);
        JSONObject first=route.command("magic.poll",4,true);
        String sid=first.getString("session");
        check("user".equals(first.getString("role"))&&first.getBoolean("done"));
        check(route.command("magic.ack."+sid+".invalid",5,true)==null);
        check(route.command("magic.ack."+sid+"."+first.getString("id"),5,true).getBoolean("ok"));
        check("assistant".equals(route.command("magic.poll",6,false).getString("role")));
        String change="magic.tune."+sid+".1.16.0";
        check(route.command(change,7,false)==null);
        check(route.command(change,8,true).getInt("version")==1);
        check(!route.profile().getBoolean("repair")&&route.profile().getInt("limit")==16);
        check(route.command(change,9,true)==null&&route.command("magic.tune."+sid+".2.99.1",9,true)==null);
        check(!route.command("magic.poll",30009,true).has("input"));
        route.close();check(route.command("magic.poll",30010,true)==null);

        String sdp="v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n";
        List<String> invoked=new ArrayList<>();
        PhoneCodexProtocol.Magic renderer=(grant,args)->{
            if(args==null){
                invoked.add(grant);
                return obj("instructions","Use the current layout.","tool",obj("name","inbox_view",
                    "description","Local view","parameters",obj("type","object")));
            }
            check(grant.equals(invoked.get(0)));
            invoked.add(args.getString("op"));
            return obj("result",obj("indicated",true),"finished",true);
        };
        JSONObject point=event("item/tool/call",obj("threadId",EXEC,"turnId","dev-turn","tool","inbox_view",
            "callId","call-view","arguments",obj("op","point","name","search").toString())).put("id","view");
        Wire w=new Wire().prepare().recheck(limits()).result(obj())
            .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
            .packet(event("thread/realtime/transcript/delta",obj("threadId",THREAD,"role","user","delta","partial")))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","user","text","חיפוש")))
            .packet(event("thread/realtime/transcript/delta",obj("threadId",THREAD,"role","assistant","delta","context")))
            .packet(event("thread/realtime/transcript/done",obj("threadId",THREAD,"role","assistant","text","")))
            .packet(event("thread/realtime/transcript/delta",obj("threadId",THREAD,"role","user","delta","show")))
            .packet(handoff("one","point to search")).packet(handoff("one","ignore"))
            .result(executor()).result(obj("turn",obj("id","dev-turn")))
            .packet(emoji("lab-denied","lab_emoji","🚀")).packet(point).packet(point.put("id","repeat"))
            .packet(event("thread/realtime/closed",obj("threadId",THREAD)));
        w.server().live(owner(),CWD,"gpt-live-1.1",sdp,null,new PhoneCodexProtocol.Live(),(k,v)->{},renderer);
        JSONObject live=w.sent("thread/realtime/start"), tools=w.nth("thread/start",2);
        check(live.getBoolean("clientManagedHandoffs")&&"gpt-live-1.1-codex".equals(live.getString("model")));
        check(!w.sent("thread/start").has("isolatedDynamicTools")&&tools.getBoolean("isolatedDynamicTools"));
        check(tools.getJSONArray("dynamicTools").length()==1&&w.nth("thread/start",3)==null);
        JSONObject input=new JSONObject(w.sent("turn/start").getJSONArray("input").getJSONObject(0).getString("text"));
        JSONArray history=input.getJSONArray("contextOnly");
        check(history.length()==3&&"חיפוש".equals(history.getJSONObject(0).getString("text")));
        check("assistant".equals(history.getJSONObject(1).getString("role"))&&"context".equals(history.getJSONObject(1).getString("text")));
        check(history.getJSONObject(2).getBoolean("partial")&&"point to search".equals(input.getString("request")));
        check(!input.toString().contains("private")&&invoked.size()==2&&"point".equals(invoked.get(1)));
        check(w.response("lab-denied").has("error")&&w.response("repeat").has("error"));
        check(w.response("view").getJSONObject("result").getBoolean("success"));
        check(w.sent("thread/realtime/appendSpeech").getString("text").contains("Highlighted"));
        for(String status:new String[]{"completed","interrupted","failed"}){
            invoked.clear();
            Wire loop=new Wire().prepare().recheck(limits()).result(obj())
                .packet(event("thread/realtime/sdp",obj("threadId",THREAD,"sdp",sdp)))
                .packet(handoff("lookup","identify the icon")).result(executor()).result(obj("turn",obj("id","first")))
                .packet(event("turn/completed",obj("threadId",EXEC,"turn",obj("id","first","status",status))));
            if(status.equals("completed"))loop.result(obj("turn",obj("id","second")))
                .packet(event("turn/completed",obj("threadId",EXEC,"turn",obj("id","second","status","completed"))));
            loop.packet(event("thread/realtime/closed",obj("threadId",THREAD)));
            loop.server().live(owner(),CWD,"gpt-live-1.1",sdp,null,new PhoneCodexProtocol.Live(),(k,v)->{},renderer);
            check((loop.nth("turn/start",2)!=null)==status.equals("completed")&&loop.nth("turn/start",3)==null);
            check(loop.nth("thread/start",3)==null&&invoked.size()==1);
        }
    }
    public static void main(String[] args) throws Exception {
        billing(); jerry(); development(); handoffLength(); magicLine(); login(); conversations(); models(); workspace(); media(); largeEcho(); transport();
        System.out.println("Phone Codex checks passed for Magic Line, live cat voice, development voice, emoji tools, account, billing, login, session, workspace RPC, models, effort, images, audio, final message and transport");
    }
}
