/*
 * Logisim-evolution - digital logic design tool and simulator
 * Copyright by the Logisim-evolution developers
 *
 * https://github.com/logisim-evolution/
 *
 * This is free software released under GNU GPLv3 license
 */

package com.cburch.logisim.web;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Minimal JSON reader and writer for the web API. Objects map to LinkedHashMap, arrays to
 * ArrayList, numbers to Double, and literals to Boolean or null.
 */
final class Json {
  private final String src;
  private int pos;

  private Json(String src) {
    this.src = src;
  }

  static Object parse(String text) {
    final var json = new Json(text);
    final var value = json.value();
    json.skip();
    if (json.pos != text.length()) throw json.error("trailing characters");
    return value;
  }

  static String write(Object value) {
    final var out = new StringBuilder();
    write(out, value);
    return out.toString();
  }

  private static void write(StringBuilder out, Object value) {
    if (value == null) {
      out.append("null");
    } else if (value instanceof String s) {
      quote(out, s);
    } else if (value instanceof Boolean || value instanceof Integer || value instanceof Long) {
      out.append(value);
    } else if (value instanceof Number n) {
      final var d = n.doubleValue();
      if (d == Math.rint(d) && Math.abs(d) < 1e15) out.append((long) d);
      else out.append(d);
    } else if (value instanceof Map<?, ?> map) {
      out.append('{');
      var first = true;
      for (final var e : map.entrySet()) {
        if (!first) out.append(',');
        first = false;
        quote(out, String.valueOf(e.getKey()));
        out.append(':');
        write(out, e.getValue());
      }
      out.append('}');
    } else if (value instanceof Iterable<?> list) {
      out.append('[');
      var first = true;
      for (final var item : list) {
        if (!first) out.append(',');
        first = false;
        write(out, item);
      }
      out.append(']');
    } else {
      quote(out, value.toString());
    }
  }

  private static void quote(StringBuilder out, String s) {
    out.append('"');
    for (var i = 0; i < s.length(); i++) {
      final var c = s.charAt(i);
      switch (c) {
        case '"' -> out.append("\\\"");
        case '\\' -> out.append("\\\\");
        case '\n' -> out.append("\\n");
        case '\r' -> out.append("\\r");
        case '\t' -> out.append("\\t");
        default -> {
          if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
          else out.append(c);
        }
      }
    }
    out.append('"');
  }

  private IllegalArgumentException error(String what) {
    return new IllegalArgumentException("JSON: " + what + " at " + pos);
  }

  private void skip() {
    while (pos < src.length() && Character.isWhitespace(src.charAt(pos))) pos++;
  }

  private Object value() {
    skip();
    if (pos >= src.length()) throw error("unexpected end");
    final var c = src.charAt(pos);
    if (c == '{') return object();
    if (c == '[') return array();
    if (c == '"') return string();
    if (src.startsWith("true", pos)) {
      pos += 4;
      return Boolean.TRUE;
    }
    if (src.startsWith("false", pos)) {
      pos += 5;
      return Boolean.FALSE;
    }
    if (src.startsWith("null", pos)) {
      pos += 4;
      return null;
    }
    return number();
  }

  private Map<String, Object> object() {
    final var map = new LinkedHashMap<String, Object>();
    pos++;
    skip();
    if (src.charAt(pos) == '}') {
      pos++;
      return map;
    }
    while (true) {
      skip();
      final var key = string();
      skip();
      if (src.charAt(pos++) != ':') throw error("':' expected");
      map.put(key, value());
      skip();
      final var c = src.charAt(pos++);
      if (c == '}') return map;
      if (c != ',') throw error("',' expected");
    }
  }

  private List<Object> array() {
    final var list = new ArrayList<>();
    pos++;
    skip();
    if (src.charAt(pos) == ']') {
      pos++;
      return list;
    }
    while (true) {
      list.add(value());
      skip();
      final var c = src.charAt(pos++);
      if (c == ']') return list;
      if (c != ',') throw error("',' expected");
    }
  }

  private String string() {
    if (src.charAt(pos) != '"') throw error("string expected");
    pos++;
    final var out = new StringBuilder();
    while (true) {
      final var c = src.charAt(pos++);
      if (c == '"') return out.toString();
      if (c != '\\') {
        out.append(c);
        continue;
      }
      final var e = src.charAt(pos++);
      switch (e) {
        case 'n' -> out.append('\n');
        case 'r' -> out.append('\r');
        case 't' -> out.append('\t');
        case 'b' -> out.append('\b');
        case 'f' -> out.append('\f');
        case 'u' -> {
          out.append((char) Integer.parseInt(src.substring(pos, pos + 4), 16));
          pos += 4;
        }
        default -> out.append(e);
      }
    }
  }

  private Double number() {
    final var start = pos;
    while (pos < src.length() && "+-0123456789.eE".indexOf(src.charAt(pos)) >= 0) pos++;
    if (start == pos) throw error("value expected");
    return Double.parseDouble(src.substring(start, pos));
  }
}
