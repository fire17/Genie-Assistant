package io.akeyo.genie.qa;

import java.io.IOException;
import static io.akeyo.genie.qa.PhoneAgentComputeVM.evaluate;

public final class PhoneAgentComputeTest {
    private static int checks;
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("check " + checks);
        checks++;
    }
    private static void limit(String program, String input) throws Exception {
        try { evaluate(program, input); throw new AssertionError("expected budget failure"); }
        catch (IOException e) { check("compute-limit".equals(e.getMessage())); }
    }
    public static void main(String[] args) throws Exception {
        check("5050".equals(evaluate("local sum=0 for i=1,tonumber(input) do sum=sum+i end return sum", "100")));
        check("🙂 שלום".equals(evaluate("return input", "🙂 שלום")));
        check("abc65".equals(evaluate("return string.sub(input,1,3)..string.byte(input,-1)", "abcA")));
        check("12".equals(evaluate("local t={3,4,5} return t[1]+t[2]+t[3]", "")));
        check("true".equals(evaluate("return math.sqrt(9)==3 and math.ceil(0.5)==1", "")));
        check("42".equals(evaluate("saved=42 return tostring(saved)", "")));
        for (String symbol : new String[]{"saved","debug","package","io","os","luajava","getmetatable","setmetatable",
                "coroutine","require","java","load","loadstring","loadfile","dofile","pcall","xpcall","string.dump",
                "string.rep","string.format","collectgarbage","print","_G"})
            check("true".equals(evaluate("return " + symbol + "==nil", "")));
        for (String code : new String[]{"return function() return 1 end", "\u001bLua", "return {}", "not lua"}) {
            try { evaluate(code, ""); throw new AssertionError("invalid source accepted"); }
            catch (IOException e) { check("compute-error".equals(e.getMessage())); }
        }
        limit("while true do end", "");
        limit("local s='x' for i=1,29 do s=s..s end return s", "");
        limit("local t={} for i=1,25000 do t[i]=i end return #t", "");
        limit("return input", new String(new char[16385]));
        limit("return input", new String(new char[65537]));
        limit(new String(new char[4097]).replace('\0',' '), "");
        Thread.currentThread().interrupt();
        try { limit("return 1", ""); } finally { Thread.interrupted(); }
        System.out.println("LuaJ restricted runtime passed " + checks + " offline checks.");
    }
}
