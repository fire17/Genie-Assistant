package io.akeyo.genie.qa;

import java.util.*;

/** Screen identifiers only. Durations always use elapsed time, never the wall clock. */
final class StoryClock {
    static final int LIMIT = 96;
    static final long DAY = 86400000L;
    static boolean testBuild(String pkg){
        return "io.akeyo.genie.qa".equals(pkg)||"io.akeyo.genie.beta".equals(pkg);
    }
    static boolean pairedDefault(boolean paired,boolean explicit,String existing){
        return "on".equals(existing)||(paired&&!explicit);
    }
    static final Set<String> SCREENS = names("app_start welcome link settings line pair invite verify approval paired ready assistant wa_loading wa_welcome wa_options wa_number wa_request wa_code wa_qr wa_error wa_connected wa_call inbox thread projects wishes calls actions agenda timer alarm event reminder message weather app calculator preferences");
    static final Set<String> EVENTS = names("role_open role_ok role_skip link_skip overlay_open usage_open line_mode line_route link_create link_ready link_copy link_share link_error link_cancel link_expired link_ok link_pause link_resume wa_start wa_manual wa_phone wa_qr_only wa_cancel wa_back wa_retry wa_requested wa_ready wa_hold wa_hold_failed wa_approved wa_finish wa_limited wa_rejected wa_timeout wa_unavailable wa_expired wa_open wa_copy wa_copy_fail wa_open_fail wa_linked wa_demo wa_unlink launch upgrade crash foreground background call_connect call_listen call_speak call_end call_error line_chatgpt line_codex line_paired line_commit line_play line_prepare line_resumed line_deferred line_recover voice_account voice_setup voice_limit voice_region voice_reply voice_runtime voice_plan voice_storage voice_session voice_login mic connection service auth model configuration unavailable timeout script_error mic_request mic_allowed mic_denied number_request number_allowed number_denied");
    private static Set<String> names(String text) {
        return Collections.unmodifiableSet(new HashSet<>(Arrays.asList(text.split(" "))));
    }

    static final class Row {
        final long seq, at, duration;
        final String kind, screen, name;
        Row(long seq, long at, String kind, String screen, String name, long duration) {
            if (seq < 1 || at < 1 || !SCREENS.contains(screen) || duration < 0 || duration > DAY ||
                !("enter".equals(kind) || "exit".equals(kind) || "event".equals(kind)) ||
                !("event".equals(kind) ? EVENTS.contains(name) : "".equals(name)) ||
                (!"exit".equals(kind) && duration != 0)) throw new IllegalArgumentException();
            this.seq=seq; this.at=at; this.kind=kind; this.screen=screen; this.name=name; this.duration=duration;
        }
    }
    final Deque<Row> rows = new ArrayDeque<>();
    private final Map<Integer,String> visible = new LinkedHashMap<>();
    String current = "";
    long seq;
    private long entered;
    private int front;
    private boolean tracking;

    void restore(Row row) {
        if (row.seq <= seq || rows.size() >= LIMIT) throw new IllegalArgumentException();
        rows.add(row);
        seq=row.seq;
    }
    private void add(long at,String kind,String screen,String name,long duration) {
        if (rows.size() >= LIMIT) rows.removeFirst();
        rows.add(new Row(++seq,at,kind,screen,name,duration));
    }
    long elapsed(long now) {
        return current.isEmpty() ? 0 : Math.min(DAY, Math.max(now-entered,0));
    }
    private void transition(long at,long now) {
        if (!tracking) return;
        String next = visible.getOrDefault(front,"");
        if (next.equals(current)) return;
        if (!current.isEmpty()) add(at,"exit",current,"",elapsed(now));
        current=next;
        entered=now;
        if (!current.isEmpty()) add(at,"enter",current,"",0);
    }
    void active(boolean value,long at,long now) {
        if (value == tracking) return;
        if (!value && !current.isEmpty()) add(at,"exit",current,"",elapsed(now));
        current="";
        tracking=value;
        transition(at,now);
    }
    void clear() {
        tracking=false; current=""; seq=0; rows.clear();
    }
    // Remember only the current view identifier for each visible host. No user data
    // or timestamps are buffered while opted out or paused.
    void resume(int id,String screen,long at,long now) {
        if (!SCREENS.contains(screen) || visible.containsKey(id)) return;
        boolean first=visible.isEmpty();
        visible.put(id,screen); front=id;
        transition(at,now);
        if (first) event("foreground",at);
    }
    void pause(int id,long at,long now) {
        if (!visible.containsKey(id)) return;
        if (visible.size()==1) event("background",at);
        visible.remove(id);
        if (id!=front) return;
        front=0;
        for (int key:visible.keySet()) front=key;
        transition(at,now);
    }
    void screen(int id,String name,long at,long now) {
        if (!visible.containsKey(id) || !SCREENS.contains(name)) return;
        visible.put(id,name);
        if (id==front) transition(at,now);
    }
    void event(String name,long at) {
        if (tracking && EVENTS.contains(name)) add(at,"event",current.isEmpty()?"app_start":current,name,0);
    }
    void crash(byte[] summary,long at) {
        // Reuse only existing event names so older paired QA tools can report
        // failures too. Never serialize the summary or any Android trace.
        if(summary!=null && summary.length==4 && summary[0]=='G' && summary[1]=='V'
                && summary[2]==1 && summary[3]>=1 && summary[3]<=3){
            event("call_error",at);
        }
        event("crash",at);
    }
    void action(int id,String name,long at) {
        if (id==front && visible.containsKey(id)) event(name,at);
    }
}
