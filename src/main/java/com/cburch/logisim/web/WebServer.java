/*
 * Logisim-evolution - digital logic design tool and simulator
 * Copyright by the Logisim-evolution developers
 *
 * https://github.com/logisim-evolution/
 *
 * This is free software released under GNU GPLv3 license
 */

package com.cburch.logisim.web;

import com.cburch.logisim.analyze.model.AnalyzerModel;
import com.cburch.logisim.data.Value;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.awt.Color;
import java.io.File;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Serves the browser UI (resources under /web) and a JSON API over one Session.
 *
 * <p>Usage: {@code java -cp logisim-evolution-all.jar com.cburch.logisim.web.WebServer
 * [--port 8766] [file.circ]}, then open http://127.0.0.1:8766/.
 *
 * <p>Listens on 127.0.0.1 only: the API reads and writes any file the user can access.
 */
public final class WebServer {
  private static final int DEFAULT_PORT = 8766;
  private static final Map<String, String> MIME = Map.of(
      "html", "text/html; charset=utf-8",
      "js", "text/javascript; charset=utf-8",
      "css", "text/css; charset=utf-8",
      "svg", "image/svg+xml",
      "png", "image/png",
      "json", "application/json");

  // Logisim's circuit and simulator state is not thread-safe; every API call runs here.
  private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> {
    final var t = new Thread(r, "web-session");
    t.setDaemon(true);
    return t;
  });
  private Session session;

  public static void main(String[] args) throws Exception {
    System.setProperty("java.awt.headless", "true");
    var port = DEFAULT_PORT;
    File file = null;
    for (var i = 0; i < args.length; i++) {
      if (args[i].equals("--port")) port = Integer.parseInt(args[++i]);
      else file = new File(args[i]).getAbsoluteFile();
    }
    new WebServer().start(port, file);
  }

  private void start(int port, File file) throws Exception {
    final File initial = file;
    // Okabe-Ito colors, distinguishable for every type of color vision; app.css .v1/.v0/.vx/.ve match.
    Value.trueColor = new Color(0x009e73);
    Value.falseColor = new Color(0xe69f00);
    Value.unknownColor = new Color(0x9aa1ad);
    Value.errorColor = new Color(0xcc79a7);
    session = worker.submit(() -> new Session(initial)).get();
    final var server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
    server.createContext("/api/", this::api);
    server.createContext("/", this::serveStatic);
    server.setExecutor(Executors.newFixedThreadPool(4));
    server.start();
    System.out.println("Logisim Web: http://127.0.0.1:" + port + "/");
  }

  // ---------- static files ----------

  private void serveStatic(HttpExchange ex) throws IOException {
    var path = ex.getRequestURI().getPath();
    if (path.equals("/")) path = "/index.html";
    if (path.contains("..")) {
      send(ex, 400, "text/plain", "bad path".getBytes(StandardCharsets.UTF_8));
      return;
    }
    // -Dlogisim.web.dir=src/main/resources/web serves the UI from the source tree, without a rebuild.
    final var devDir = System.getProperty("logisim.web.dir");
    try (final var in = devDir != null
        ? openOrNull(new File(devDir, path.substring(1)))
        : WebServer.class.getResourceAsStream("/web" + path)) {
      if (in == null) {
        send(ex, 404, "text/plain", "not found".getBytes(StandardCharsets.UTF_8));
        return;
      }
      final var ext = path.substring(path.lastIndexOf('.') + 1);
      ex.getResponseHeaders().set("Cache-Control", "no-cache");
      send(ex, 200, MIME.getOrDefault(ext, "application/octet-stream"), in.readAllBytes());
    }
  }

  private static java.io.InputStream openOrNull(File f) throws IOException {
    return f.isFile() ? new java.io.FileInputStream(f) : null;
  }

  // ---------- API ----------

  private void api(HttpExchange ex) throws IOException {
    final var path = ex.getRequestURI().getPath().substring("/api/".length());
    final var query = query(ex.getRequestURI().getRawQuery());
    final Map<String, Object> body;
    try {
      body = ex.getRequestMethod().equals("POST") ? body(ex) : Map.of();
    } catch (IllegalArgumentException e) {
      sendJson(ex, 400, Map.of("error", e.getMessage()));
      return;
    }
    try {
      if (path.equals("img") || path.equals("icon")) {
        final byte[] png = run(() -> path.equals("img")
            ? session.componentImage(Integer.parseInt(query.get("id")),
                Double.parseDouble(query.getOrDefault("s", "4")), "d".equals(query.get("t")))
            : session.toolIcon(query.get("lib"), query.get("tool"), "d".equals(query.get("t"))));
        ex.getResponseHeaders().set("Cache-Control", "max-age=3600");
        send(ex, 200, "image/png", png);
        return;
      }
      final Object result = run(() -> handle(path, query, body));
      sendJson(ex, 200, result);
    } catch (ExecutionException e) {
      final var cause = e.getCause();
      final var msg = cause.getMessage() == null ? cause.toString() : cause.getMessage();
      if (!(cause instanceof IllegalArgumentException)) cause.printStackTrace();
      sendJson(ex, cause instanceof IllegalArgumentException ? 400 : 500, Map.of("error", msg));
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      sendJson(ex, 500, Map.of("error", "interrupted"));
    }
  }

  private <T> T run(Callable<T> task) throws ExecutionException, InterruptedException {
    return worker.submit(task).get();
  }

  @SuppressWarnings("unchecked")
  private Object handle(String path, Map<String, String> q, Map<String, Object> b) throws Exception {
    switch (path) {
      case "state":
        return session.state();
      case "doc":
        return snapshot();
      case "library":
        return session.library();
      case "attrs":
        return session.attrsDoc(Integer.parseInt(q.get("id")));
      case "preview":
        return session.preview((String) b.get("lib"), (String) b.get("tool"), (Map<?, ?>) b.get("attrs"),
            b.get("s") instanceof Number n ? n.doubleValue() : 4, Boolean.TRUE.equals(b.get("dark")));
      case "files":
        return files(q.get("dir"));
      case "open":
        return open(b);
      case "save":
        session.save(file(b.get("path")));
        return session.state();
      case "select":
        session.selectCircuit((String) b.get("circuit"));
        return snapshot();
      case "renameCircuit":
        session.renameCircuit((String) b.get("name"), (String) b.get("to"));
        return snapshot();
      case "removeCircuit":
        session.removeCircuit((String) b.get("name"));
        return snapshot();
      case "setMain":
        session.setMainCircuit((String) b.get("name"));
        return snapshot();
      case "addCircuit":
        session.addCircuit((String) b.get("name"));
        return snapshot();
      case "edit":
        return edit((List<Object>) b.get("ops"));
      case "undo":
        session.undo();
        return snapshot();
      case "redo":
        session.redo();
        return snapshot();
      case "poke":
        session.poke(((Number) b.get("id")).intValue(), (String) b.get("value"));
        return snapshot();
      case "pokeEvent":
        session.pokeEvent(((Number) b.get("id")).intValue(), (String) b.get("kind"),
            b.get("x") instanceof Number x ? x.intValue() : 0, b.get("y") instanceof Number y ? y.intValue() : 0,
            b.get("keyCode") instanceof Number k ? k.intValue() : 0, (String) b.get("keyChar"));
        return snapshot();
      case "clock":
        session.clock((Boolean) b.get("run"), b.get("hz") instanceof Number h ? h.doubleValue() : null,
            b.get("ticks") instanceof Number t ? t.intValue() : null);
        return snapshot();
      case "reset":
        session.resetSimulation();
        return snapshot();
      case "analyze":
        return Analysis.ofCircuit(session.project(), session.circuit((String) b.get("circuit")));
      case "table":
        return Analysis.doc(tableModel(b));
      case "expr":
        return Analysis.doc(exprModel(b));
      case "build":
        Analysis.build(session.project(), b.containsKey("exprs") ? exprModel(b) : tableModel(b),
            (String) b.get("name"), Boolean.TRUE.equals(b.get("twoInputs")),
            Boolean.TRUE.equals(b.get("nands")));
        return snapshot();
      default:
        throw new IllegalArgumentException("API " + path + " はありません。");
    }
  }

  private static File file(Object path) {
    return path == null ? null : new File((String) path);
  }

  private Object open(Map<String, Object> b) throws Exception {
    try {
      session.open(file(b.get("path")), (String) b.get("autosave"));
    } catch (Session.AutosavePending e) {
      return Map.of("autosavePending", e.file.getAbsolutePath());
    }
    return snapshot();
  }

  private Object edit(List<Object> ops) {
    final var ids = session.edit(ops);
    final var m = snapshot();
    m.put("added", ids);
    return m;
  }

  @SuppressWarnings("unchecked")
  private static AnalyzerModel tableModel(Map<String, Object> b) {
    return Analysis.ofTable(strings(b.get("inputs")), strings(b.get("outputs")), strings(b.get("columns")));
  }

  @SuppressWarnings("unchecked")
  private static AnalyzerModel exprModel(Map<String, Object> b) {
    final var exprs = new LinkedHashMap<String, String>();
    for (final var e : ((Map<String, Object>) b.get("exprs")).entrySet()) {
      exprs.put(e.getKey(), String.valueOf(e.getValue()));
    }
    return Analysis.ofExpressions(strings(b.get("inputs")), exprs);
  }

  private static List<String> strings(Object o) {
    if (!(o instanceof List<?> list)) throw new IllegalArgumentException("一覧が必要です。");
    final var out = new ArrayList<String>();
    for (final var x : list) out.add(String.valueOf(x));
    return out;
  }

  private Map<String, Object> snapshot() {
    final var m = new LinkedHashMap<String, Object>();
    m.put("state", session.state());
    m.put("doc", session.circuitDoc());
    return m;
  }

  /** Lists folders and .circ files, for the open and save dialogs. */
  private static Map<String, Object> files(String dir) {
    final var d = new File(dir == null || dir.isEmpty() ? System.getProperty("user.home") : dir);
    if (!d.isDirectory()) throw new IllegalArgumentException(d + " はフォルダではありません。");
    final var dirs = new ArrayList<String>();
    final var circs = new ArrayList<String>();
    final var list = d.listFiles();
    if (list != null) {
      java.util.Arrays.sort(list);
      for (final var f : list) {
        if (f.getName().startsWith(".")) continue;
        if (f.isDirectory()) dirs.add(f.getName());
        else if (f.getName().endsWith(".circ")) circs.add(f.getName());
      }
    }
    final var m = new LinkedHashMap<String, Object>();
    m.put("dir", d.getAbsolutePath());
    m.put("parent", d.getParent());
    m.put("dirs", dirs);
    m.put("files", circs);
    return m;
  }

  // ---------- HTTP helpers ----------

  @SuppressWarnings("unchecked")
  private static Map<String, Object> body(HttpExchange ex) throws IOException {
    final var text = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    if (text.isBlank()) return Map.of();
    final var v = Json.parse(text);
    if (!(v instanceof Map)) throw new IllegalArgumentException("JSON object expected");
    return (Map<String, Object>) v;
  }

  private static Map<String, String> query(String raw) {
    final var m = new HashMap<String, String>();
    if (raw == null) return m;
    for (final var part : raw.split("&")) {
      final var eq = part.indexOf('=');
      if (eq < 0) continue;
      m.put(URLDecoder.decode(part.substring(0, eq), StandardCharsets.UTF_8),
          URLDecoder.decode(part.substring(eq + 1), StandardCharsets.UTF_8));
    }
    return m;
  }

  private static void sendJson(HttpExchange ex, int status, Object value) throws IOException {
    send(ex, status, "application/json; charset=utf-8", Json.write(value).getBytes(StandardCharsets.UTF_8));
  }

  private static void send(HttpExchange ex, int status, String type, byte[] data) throws IOException {
    ex.getResponseHeaders().set("Content-Type", type);
    ex.sendResponseHeaders(status, data.length);
    try (final var out = ex.getResponseBody()) {
      out.write(data);
    }
  }
}
