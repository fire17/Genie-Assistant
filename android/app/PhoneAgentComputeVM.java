package io.akeyo.genie.qa;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.function.DoubleUnaryOperator;
import org.luaj.vm2.*;
import org.luaj.vm2.compiler.LuaC;
import org.luaj.vm2.lib.*;

/** One source-only LuaJ JME chunk. Production invokes this only in a fresh
 * isolated process. Never install platform, package, base, debug or IO libraries. */
final class PhoneAgentComputeVM {
    static void validate(String program, String input) throws IOException {
        if (program == null || input == null || program.isEmpty() || program.indexOf('\u001b') >= 0
                || program.indexOf('\0') >= 0) throw new IOException("compute-error");
        if (program.length() > 4096 || input.length() > 65536) throw new IOException("compute-limit");
    }
    private static final class Exhausted extends Error {}
    // Attach only the Java instruction hook. No script-visible debug table or
    // protected calls can change this hook or swallow its stop signal.
    private static final class Budget extends DebugLib {
        final long deadline = System.nanoTime() + 500_000_000L;
        int steps = 150000, slots = 16384, bytes = 1 << 20;
        int[] code;
        LuaValue[] stack;
        void check() {
            if (System.nanoTime() - deadline >= 0 || Thread.currentThread().isInterrupted()) throw new Exhausted();
        }
        void allocate(int count) {
            if (count < 0 || count > 65536 || (bytes -= count) < 0) throw new Exhausted();
        }
        @Override public void onCall(LuaClosure c, Varargs args, LuaValue[] values) {
            code = c.p.code; stack = values;
        }
        @Override public void onReturn() {}
        @Override public String traceback(int level) { return ""; }
        @Override public void onInstruction(int pc, Varargs args, int top) {
            if (--steps < 0) throw new Exhausted();
            if ((steps & 255) == 0) check();
            int i = code[pc];
            switch (Lua.GET_OPCODE(i)) {
                case Lua.OP_NEWTABLE: slots -= 8 + Lua.GETARG_B(i) + Lua.GETARG_C(i); break;
                case Lua.OP_SETLIST: slots -= Lua.GETARG_B(i) == 0 ? stack.length : Lua.GETARG_B(i); break;
                case Lua.OP_SETTABLE: case Lua.OP_SETTABUP: slots--; break;
                case Lua.OP_CONCAT:
                    int length = 0;
                    for (int j = Lua.GETARG_B(i); j <= Lua.GETARG_C(i); j++) {
                        LuaValue part = stack[j];
                        length += part.type() == LuaValue.TSTRING ? part.rawlen() : 32;
                    }
                    allocate(length);
                    break;
            }
            if (slots < 0) throw new Exhausted();
        }
    }
    private static void unary(LuaTable table, String name, DoubleUnaryOperator fn) {
        table.set(name, new OneArgFunction() {
            @Override public LuaValue call(LuaValue n) { return valueOf(fn.applyAsDouble(n.checkdouble())); }
        });
    }
    private static Globals environment(Budget budget, String input) {
        Globals env = new Globals();
        env.debuglib = budget;
        env.set("input", LuaValue.valueOf(input.getBytes(StandardCharsets.UTF_8)));
        env.set("tonumber", new OneArgFunction() {
            @Override public LuaValue call(LuaValue x) { return x.tonumber(); }
        });
        env.set("tostring", new OneArgFunction() {
            @Override public LuaValue call(LuaValue x) { return x.checkstring(); }
        });
        env.set("type", new OneArgFunction() {
            @Override public LuaValue call(LuaValue x) { return valueOf(x.typename()); }
        });
        LuaTable math = new LuaTable();
        unary(math, "abs", Math::abs); unary(math, "sqrt", Math::sqrt);
        unary(math, "floor", Math::floor); unary(math, "ceil", Math::ceil);
        unary(math, "sin", Math::sin); unary(math, "cos", Math::cos);
        unary(math, "log", Math::log); unary(math, "exp", Math::exp);
        math.set("pi", LuaValue.valueOf(Math.PI)); env.set("math", math);
        LuaTable string = new LuaTable();
        string.set("len", new OneArgFunction() {
            @Override public LuaValue call(LuaValue x) { return valueOf(x.checkstring().rawlen()); }
        });
        string.set("byte", new TwoArgFunction() {
            @Override public LuaValue call(LuaValue x, LuaValue n) {
                LuaString s = x.checkstring(); int i = index(n.optint(1), s.rawlen());
                return i < 1 || i > s.rawlen() ? NIL : valueOf(s.luaByte(i - 1));
            }
        });
        string.set("sub", new ThreeArgFunction() {
            @Override public LuaValue call(LuaValue x, LuaValue a, LuaValue b) {
                LuaString s = x.checkstring(); int len = s.rawlen();
                int start = Math.max(1, index(a.checkint(), len)) - 1;
                int end = Math.min(len, index(b.optint(-1), len));
                if (start >= end) return valueOf("");
                budget.allocate(end - start);
                return s.substring(start, end);
            }
        });
        env.set("string", string);
        return env;
    }
    private static int index(int i, int length) { return i < 0 ? length + 1 + i : i; }

    static String evaluate(String program, String input) throws IOException {
        validate(program, input);
        try {
            Budget budget = new Budget();
            Prototype compiled = LuaC.instance.compile(new ByteArrayInputStream(
                program.getBytes(StandardCharsets.UTF_8)), "calculation");
            if (compiled.p.length != 0) throw new IOException("compute-error");
            budget.check();
            LuaValue result = new LuaClosure(compiled, environment(budget, input)).call();
            budget.check();
            if (result.isboolean()) return result.tojstring();
            if (!result.isstring()) throw new IOException("compute-error");
            LuaString text = result.checkstring();
            if (text.rawlen() > 16384) throw new Exhausted();
            return new String(text.m_bytes, text.m_offset, text.m_length, StandardCharsets.UTF_8);
        } catch (Exhausted | StackOverflowError | OutOfMemoryError e) {
            throw new IOException("compute-limit");
        } catch (Exception e) {
            throw new IOException("compute-error");
        }
    }
}
