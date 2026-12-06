/*
 * Logisim-evolution - digital logic design tool and simulator
 * Copyright by the Logisim-evolution developers
 *
 * https://github.com/logisim-evolution/
 *
 * This is free software released under GNU GPLv3 license
 */

package com.cburch.logisim.web;

import com.cburch.logisim.circuit.Circuit;
import com.cburch.logisim.circuit.CircuitAttributes;
import com.cburch.logisim.circuit.CircuitMutation;
import com.cburch.logisim.circuit.CircuitState;
import com.cburch.logisim.circuit.Simulator;
import com.cburch.logisim.circuit.SubcircuitFactory;
import com.cburch.logisim.circuit.Wire;
import com.cburch.logisim.comp.Component;
import com.cburch.logisim.data.Attribute;
import com.cburch.logisim.data.AttributeSet;
import com.cburch.logisim.data.Location;
import com.cburch.logisim.data.Value;
import com.cburch.logisim.file.LoadFailedException;
import com.cburch.logisim.file.Loader;
import com.cburch.logisim.file.LogisimFile;
import com.cburch.logisim.file.LogisimFileActions;
import com.cburch.logisim.gui.log.ComponentSelector;
import com.cburch.logisim.instance.InstanceFactory;
import com.cburch.logisim.instance.InstancePoker;
import com.cburch.logisim.instance.InstanceStateImpl;
import com.cburch.logisim.instance.StdAttr;
import com.cburch.logisim.proj.Project;
import com.cburch.logisim.proj.ProjectActions;
import com.cburch.logisim.std.wiring.Pin;
import com.cburch.logisim.tools.AddTool;
import com.cburch.logisim.tools.Library;
import com.cburch.logisim.util.StringUtil;
import com.cburch.logisim.util.SyntaxChecker;
import java.awt.event.KeyEvent;
import java.awt.event.MouseEvent;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import javax.swing.JComboBox;
import javax.swing.JPanel;

/**
 * One open Logisim project and the operations the web API performs on it.
 *
 * <p>Not thread-safe: WebServer calls every method from its single worker thread.
 */
final class Session {
  /** Library name the API uses for the circuits of the open file. */
  static final String FILE_LIB = "#file";

  private Project proj;
  private File file;
  private final Map<Object, Integer> ids = new IdentityHashMap<>();
  private final Map<Integer, Object> byId = new HashMap<>();
  private int nextId = 1;
  private volatile int propagations;
  private int docPropagations;
  // Bumped after each change; the client appends it to image URLs so the browser refetches them.
  private int version;
  // Differs between server runs, so the browser does not reuse images cached by an earlier run.
  private static final long BOOT = System.currentTimeMillis();

  /** Set when the file given at startup has an autosave; the client asks the user what to do. */
  private File pendingAutosave;

  Session(File initial) throws LoadFailedException {
    try {
      open(initial, null);
    } catch (AutosavePending e) {
      open(null, null);
      pendingAutosave = initial;
    }
  }

  Project project() {
    return proj;
  }

  // ---------- file ----------

  /** Thrown when the file has an autosave and the client has not chosen to load or discard it. */
  static final class AutosavePending extends RuntimeException {
    private static final long serialVersionUID = 1L;
    final File file;

    AutosavePending(File file) {
      super("自動保存のファイルがあります。");
      this.file = file;
    }
  }

  /** Answers Logisim's "load the autosave?" dialog with the client's choice instead of showing it. */
  private static final class WebLoader extends Loader {
    private final int autosaveChoice;

    WebLoader(int autosaveChoice) {
      super(null);
      this.autosaveChoice = autosaveChoice;
    }

    @Override
    public int showOptions(String message, String title, String[] options, int initialSelection) {
      return autosaveChoice;
    }
  }

  // Same name as Loader.determineAutosaveName(), which is private to its package.
  private static File autosaveOf(File f) {
    final var ext = f.getName().endsWith(Loader.LOGISIM_EXTENSION) ? ".autosave" : ".circ.autosave";
    return new File(f.getParentFile(), "." + f.getName() + ext);
  }

  /**
   * Opens a file, or a new project when f is null.
   *
   * @param autosave "load" or "discard" when the file has an autosave; null throws AutosavePending
   */
  void open(File f, String autosave) throws LoadFailedException {
    if (f != null && autosave == null && autosaveOf(f).exists()) throw new AutosavePending(f);
    // Option 0 of Logisim's dialog loads the autosave, option 1 deletes it.
    final var loader = new WebLoader("load".equals(autosave) ? 0 : 1);
    final var lf = (f == null) ? ProjectActions.createNewFile(null) : loader.openLogisimFile(f);
    if (proj != null) proj.getSimulator().shutDown();
    proj = new Project(lf);
    // Removing a component asks its circuit for the project; loaded circuits do not have one.
    for (final var c : lf.getCircuits()) c.setProject(proj);
    file = f;
    pendingAutosave = null;
    ids.clear();
    byId.clear();
    proj.setCurrentCircuit(lf.getMainCircuit());
    final Simulator sim = proj.getSimulator();
    sim.addSimulatorListener(
        new Simulator.Listener() {
          @Override
          public void simulatorReset(Simulator.Event e) {}

          @Override
          public void simulatorStateChanged(Simulator.Event e) {}

          @Override
          public void propagationCompleted(Simulator.Event e) {
            propagations++;
          }
        });
    sim.setAutoPropagation(true);
    settle();
  }

  void save(File dest) throws IOException {
    if (dest == null) dest = file;
    if (dest == null) throw new IOException("保存先が指定されていません。");
    final var lf = proj.getLogisimFile();
    // Loader.save also stops the autosave thread and deletes the autosave file.
    if (!lf.getLoader().save(lf, dest)) throw new IOException(dest + " に書き込めませんでした。");
    file = dest;
    proj.setFileAsClean();
  }

  Map<String, Object> state() {
    final var m = new LinkedHashMap<String, Object>();
    m.put("file", file == null ? null : file.getAbsolutePath());
    m.put("name", file == null ? "新規" : file.getName());
    final var names = new ArrayList<String>();
    for (final var c : proj.getLogisimFile().getCircuits()) names.add(c.getName());
    m.put("circuits", names);
    m.put("current", proj.getCurrentCircuit().getName());
    m.put("main", proj.getLogisimFile().getMainCircuit().getName());
    m.put("dirty", proj.isFileDirty());
    m.put("canUndo", proj.getLastAction() != null);
    m.put("canRedo", proj.getCanRedo());
    m.put("version", version);
    m.put("pendingAutosave", pendingAutosave == null ? null : pendingAutosave.getAbsolutePath());
    final var sim = proj.getSimulator();
    m.put("clock", Map.of("running", sim.isAutoTicking(), "hz", sim.getTickFrequency(), "present", hasClock()));
    return m;
  }

  void selectCircuit(String name) {
    final var c = circuit(name);
    proj.setCurrentCircuit(c);
    settle();
  }

  Circuit circuit(String name) {
    if (name == null) return proj.getCurrentCircuit();
    final var c = proj.getLogisimFile().getCircuit(name);
    if (c == null) throw new IllegalArgumentException("回路 " + name + " がありません。");
    return c;
  }

  /**
   * Refuses names that Logisim would rename when the file is next opened (XmlReader keeps only
   * HDL identifiers), and names already in use.
   */
  static void checkCircuitName(LogisimFile lf, String name, Circuit self) {
    if (name == null || name.isBlank()) throw new IllegalArgumentException("回路名を入力してください。");
    if (SyntaxChecker.getErrorMessage(name, null) != null) {
      throw new IllegalArgumentException("回路名 " + name + " は使えません。英字で始め、英字・数字・_ だけで書いてください。");
    }
    final var other = lf.getCircuit(name);
    if (other != null && other != self) throw new IllegalArgumentException("回路 " + name + " は既にあります。");
  }

  void renameCircuit(String oldName, String newName) {
    final var c = circuit(oldName);
    if (oldName.equals(newName)) return;
    checkCircuitName(proj.getLogisimFile(), newName, c);
    // Logisim refuses a circuit named like one of its own pins, with a dialog this server cannot show.
    for (final var comp : c.getNonWires()) {
      if (comp.getFactory() == Pin.FACTORY && newName.equalsIgnoreCase(comp.getAttributeSet().getValue(StdAttr.LABEL))) {
        throw new IllegalArgumentException("回路名を、その回路のピンの名前 " + newName + " と同じにはできません。");
      }
    }
    c.getStaticAttributes().setValue(CircuitAttributes.NAME_ATTR, newName);
    proj.setForcedDirty();
    version++;
  }

  void addCircuit(String name) {
    checkCircuitName(proj.getLogisimFile(), name, null);
    final var c = new Circuit(name, proj.getLogisimFile(), proj);
    proj.doAction(LogisimFileActions.addCircuit(c));
    proj.setCurrentCircuit(c);
    version++;
  }

  void removeCircuit(String name) {
    final var c = circuit(name);
    if (proj.getLogisimFile().getCircuits().size() == 1) {
      throw new IllegalArgumentException("最後の 1 つの回路は削除できません。");
    }
    if (!proj.getDependencies().canRemove(c)) {
      throw new IllegalArgumentException("回路 " + name + " は、ほかの回路の部品として使われているため削除できません。");
    }
    if (proj.getCurrentCircuit() == c) {
      for (final var other : proj.getLogisimFile().getCircuits()) {
        if (other != c) {
          proj.setCurrentCircuit(other);
          break;
        }
      }
    }
    proj.doAction(LogisimFileActions.removeCircuit(c));
    settle();
  }

  void setMainCircuit(String name) {
    proj.doAction(LogisimFileActions.setMainCircuit(circuit(name)));
    version++;
  }

  // ---------- ids ----------

  int idOf(Object o) {
    return ids.computeIfAbsent(o, k -> {
      final var id = nextId++;
      byId.put(id, k);
      return id;
    });
  }

  Object byId(int id) {
    final var o = byId.get(id);
    if (o == null) throw new IllegalArgumentException("部品 " + id + " がありません。");
    return o;
  }

  Component component(int id) {
    return (Component) byId(id);
  }

  // ---------- circuit document ----------

  Map<String, Object> circuitDoc() {
    final var circ = proj.getCurrentCircuit();
    // Auto ticking propagates without an API call; stateful parts need new images.
    if (propagations != docPropagations) {
      docPropagations = propagations;
      version++;
    }
    final var state = proj.getCircuitState();
    // Drop ids of components that an edit or undo replaced.
    final Set<Object> live = Collections.newSetFromMap(new IdentityHashMap<>());
    live.addAll(circ.getNonWires());
    live.addAll(circ.getWires());
    ids.keySet().retainAll(live);
    byId.values().retainAll(live);

    final var comps = new ArrayList<Object>();
    final var g = Render.scratchGraphics();
    for (final var comp : circ.getNonWires()) comps.add(compDoc(comp, state, g));
    g.dispose();
    final var wires = new ArrayList<Object>();
    for (final var w : circ.getWires()) {
      final var m = new LinkedHashMap<String, Object>();
      m.put("id", idOf(w));
      m.put("x1", w.getEnd0().getX());
      m.put("y1", w.getEnd0().getY());
      m.put("x2", w.getEnd1().getX());
      m.put("y2", w.getEnd1().getY());
      m.put("v", valueClass(state.getValue(w.getEnd0())));
      wires.add(m);
    }
    final var m = new LinkedHashMap<String, Object>();
    m.put("circuit", circ.getName());
    m.put("version", version);
    m.put("boot", BOOT);
    m.put("comps", comps);
    m.put("wires", wires);
    return m;
  }

  private Map<String, Object> compDoc(Component comp, CircuitState state, java.awt.Graphics g) {
    final var m = new LinkedHashMap<String, Object>();
    final var f = comp.getFactory();
    m.put("id", idOf(comp));
    m.put("type", f.getName());
    m.put("display", f.getDisplayName());
    m.put("x", comp.getLocation().getX());
    m.put("y", comp.getLocation().getY());
    final var b = comp.getBounds();
    m.put("bounds", List.of(b.getX(), b.getY(), b.getWidth(), b.getHeight()));
    final var vb = Render.visibleBounds(comp, g);
    m.put("img", List.of(vb.getX(), vb.getY(), vb.getWidth(), vb.getHeight()));
    final var ends = new ArrayList<Object>();
    for (final var e : comp.getEnds()) {
      final var em = new LinkedHashMap<String, Object>();
      em.put("x", e.getLocation().getX());
      em.put("y", e.getLocation().getY());
      em.put("io", e.isInput() && e.isOutput() ? "io" : e.isOutput() ? "out" : "in");
      em.put("w", e.getWidth().getWidth());
      ends.add(em);
    }
    m.put("ends", ends);
    m.put("rv", renderVersion(comp));
    final var label = comp.getAttributeSet().containsAttribute(StdAttr.LABEL)
        ? comp.getAttributeSet().getValue(StdAttr.LABEL) : null;
    m.put("label", label);
    if (f != Pin.FACTORY && f instanceof InstanceFactory inf && inf.getInstancePokerClass() != null) m.put("poke", true);
    if (f == Pin.FACTORY) {
      final var input = Pin.FACTORY.isInputPin(com.cburch.logisim.instance.Instance.getInstanceFor(comp));
      m.put("pin", input ? "in" : "out");
      m.put("value", state == null ? null : valueText(Pin.FACTORY.getValue(state.getInstanceState(comp))));
    }
    return m;
  }

  /**
   * Changes whenever the component's image may change: on any attribute change, and for parts
   * that draw their state (pins, LEDs, memories) on every simulation step. Gates draw no state.
   */
  private int renderVersion(Component comp) {
    final var attrs = comp.getAttributeSet();
    var h = 17;
    for (final Attribute<?> a : attrs.getAttributes()) h = 31 * h + String.valueOf(attrs.getValue(a)).hashCode();
    final var stateless = comp.getFactory().getClass().getPackageName().equals("com.cburch.logisim.std.gates");
    return stateless ? h : 31 * h + version;
  }

  static String valueClass(Value v) {
    if (v == null || v == Value.NIL) return "x";
    if (v.getWidth() > 1) return v.isErrorValue() ? "e" : v.isFullyDefined() ? "bus" : "x";
    if (v == Value.TRUE) return "1";
    if (v == Value.FALSE) return "0";
    if (v.isErrorValue()) return "e";
    return "x";
  }

  static String valueText(Value v) {
    return v == null ? null : v.toDisplayString();
  }

  Map<String, Object> attrsDoc(int id) {
    final var comp = component(id);
    final var attrs = comp.getAttributeSet();
    final var list = new ArrayList<Object>();
    for (final Attribute<?> a : attrs.getAttributes()) {
      if (a.isHidden() || attrs.isReadOnly(a)) continue;
      list.add(attrDoc(attrs, a));
    }
    final var m = new LinkedHashMap<String, Object>();
    m.put("id", id);
    m.put("type", comp.getFactory().getName());
    m.put("display", comp.getFactory().getDisplayName());
    m.put("attrs", list);
    return m;
  }

  @SuppressWarnings("unchecked")
  private static <V> Map<String, Object> attrDoc(AttributeSet attrs, Attribute<V> a) {
    final var m = new LinkedHashMap<String, Object>();
    final V value = attrs.getValue(a);
    m.put("key", a.getName());
    m.put("name", a.getDisplayName());
    m.put("value", value == null ? "" : a.toStandardString(value));
    m.put("display", value == null ? "" : a.toDisplayString(value));
    // Option attributes are private classes; their combo-box editor exposes the choices.
    try {
      final var editor = a.getCellEditor(null, value);
      if (editor instanceof JComboBox<?> box) {
        final var opts = new ArrayList<Object>();
        for (var i = 0; i < box.getItemCount(); i++) {
          final var item = (V) box.getItemAt(i);
          opts.add(List.of(a.toStandardString(item), a.toDisplayString(item)));
        }
        m.put("options", opts);
      }
    } catch (RuntimeException ignored) {
      // A custom editor (color, font) has no list of choices; the client shows a text field.
    }
    return m;
  }

  // ---------- library ----------

  List<Object> library() {
    final var out = new ArrayList<Object>();
    final var lf = proj.getLogisimFile();
    out.add(libDoc(FILE_LIB, "この回路ファイル", lf));
    for (final var lib : lf.getLibraries()) {
      if (lib.isHidden()) continue;
      out.add(libDoc(lib.getName(), lib.getDisplayName(), lib));
    }
    return out;
  }

  private static Map<String, Object> libDoc(String name, String display, Library lib) {
    final var tools = new ArrayList<Object>();
    for (final var t : lib.getTools()) {
      if (!(t instanceof AddTool)) continue;
      tools.add(List.of(t.getName(), t.getDisplayName()));
    }
    final var m = new LinkedHashMap<String, Object>();
    m.put("name", name);
    m.put("display", display);
    m.put("tools", tools);
    return m;
  }

  AddTool tool(String lib, String name) {
    final var lf = proj.getLogisimFile();
    final Library l = FILE_LIB.equals(lib) ? lf : lf.getLibrary(lib);
    if (l == null) throw new IllegalArgumentException("ライブラリ " + lib + " がありません。");
    final var t = l.getTool(name);
    if (!(t instanceof AddTool at)) throw new IllegalArgumentException("部品 " + name + " がありません。");
    return at;
  }

  // ---------- editing ----------

  /** Applies a list of edit operations as one undoable action. */
  @SuppressWarnings("unchecked")
  List<Integer> edit(List<Object> ops) {
    final var circ = proj.getCurrentCircuit();
    final var xn = new CircuitMutation(circ);
    final var added = new ArrayList<Component>();
    for (final var o : ops) {
      final var op = (Map<String, Object>) o;
      switch ((String) op.get("op")) {
        case "add" -> {
          final var t = tool((String) op.get("lib"), (String) op.get("tool"));
          final var f = t.getFactory();
          if (f instanceof SubcircuitFactory sf && !proj.getDependencies().canAdd(circ, sf.getSubcircuit())) {
            throw new IllegalArgumentException(
                "回路 " + sf.getSubcircuit().getName() + " は " + circ.getName() + " を含むため、" + circ.getName() + " に配置できません。");
          }
          final var attrs = (AttributeSet) t.getAttributeSet().clone();
          if (op.get("attrs") instanceof Map<?, ?> am) {
            for (final var e : am.entrySet()) setAttr(attrs, (String) e.getKey(), String.valueOf(e.getValue()));
          }
          final var c = f.createComponent(loc(op, "x", "y"), attrs);
          xn.add(c);
          added.add(c);
        }
        case "wire" -> {
          final var a = loc(op, "x1", "y1");
          final var b = loc(op, "x2", "y2");
          if (!a.equals(b)) {
            final var w = Wire.create(a, b);
            xn.add(w);
            added.add(w);
          }
        }
        case "remove" -> xn.remove(component(num(op, "id")));
        case "move" -> {
          final var c = component(num(op, "id"));
          final var dx = num(op, "dx");
          final var dy = num(op, "dy");
          final Component moved;
          if (c instanceof Wire w) {
            moved = Wire.create(w.getEnd0().translate(dx, dy), w.getEnd1().translate(dx, dy));
          } else {
            moved = c.getFactory().createComponent(
                c.getLocation().translate(dx, dy), (AttributeSet) c.getAttributeSet().clone());
          }
          xn.replace(c, moved);
          added.add(moved);
        }
        case "attr" -> {
          final var c = component(num(op, "id"));
          final var a = c.getAttributeSet().getAttribute((String) op.get("key"));
          if (a == null) throw new IllegalArgumentException("属性 " + op.get("key") + " がありません。");
          xn.set(c, a, parse(a, String.valueOf(op.get("value"))));
        }
        default -> throw new IllegalArgumentException("操作 " + op.get("op") + " は未対応です。");
      }
    }
    if (!xn.isEmpty()) proj.doAction(xn.toAction(StringUtil.constantGetter("編集")));
    settle();
    final var newIds = new ArrayList<Integer>();
    for (final var c : added) if (circ.contains(c)) newIds.add(idOf(c));
    return newIds;
  }

  private static void setAttr(AttributeSet attrs, String key, String value) {
    final var a = attrs.getAttribute(key);
    if (a != null) setValue(attrs, a, value);
  }

  @SuppressWarnings("unchecked")
  private static <V> void setValue(AttributeSet attrs, Attribute<V> a, String value) {
    attrs.setValue(a, (V) parse(a, value));
  }

  private static Object parse(Attribute<?> a, String value) {
    try {
      return a.parse(value);
    } catch (RuntimeException e) {
      throw new IllegalArgumentException(a.getDisplayName() + " の値 " + value + " を解釈できません。");
    }
  }

  private static Location loc(Map<String, Object> op, String kx, String ky) {
    return Location.create(num(op, kx), num(op, ky), true);
  }

  private static int num(Map<String, Object> op, String key) {
    final var v = op.get(key);
    if (!(v instanceof Number n)) throw new IllegalArgumentException(key + " がありません。");
    return (int) Math.round(n.doubleValue());
  }

  void undo() {
    proj.undoAction();
    settle();
  }

  void redo() {
    proj.redoAction();
    settle();
  }

  // ---------- simulation ----------

  /** Toggles an input pin (one bit), or sets it to the given value (several bits). */
  void poke(int id, String value) {
    final var comp = component(id);
    if (comp.getFactory() != Pin.FACTORY) throw new IllegalArgumentException("入力ピンではありません。");
    final var st = proj.getCircuitState().getInstanceState(comp);
    final var width = comp.getAttributeSet().getValue(StdAttr.WIDTH).getWidth();
    final Value next;
    if (value != null) {
      next = Value.createKnown(width, Long.parseLong(value, 2));
    } else {
      final var cur = Pin.FACTORY.getValue(st);
      next = width == 1 ? (cur == Value.TRUE ? Value.FALSE : Value.TRUE) : Value.createKnown(width, 0);
    }
    Pin.FACTORY.driveInputPin(st, next);
    st.fireInvalidated();
    settle();
  }

  // Source of the mouse and key events given to pokers; pokers read only the coordinates and keys.
  private static final JPanel EVENT_SOURCE = new JPanel();
  // Pokers of the gestures in progress: a press and its release go to the same poker instance.
  private final Map<Component, InstancePoker> pokers = new IdentityHashMap<>();

  /**
   * Sends a mouse or key event to a component's poker, as the Swing poke tool does.
   *
   * @param kind "down", "drag", "up" (mouse, circuit coordinates x and y) or "key" (pressed,
   *     typed and released in one call)
   */
  void pokeEvent(int id, String kind, int x, int y, int keyCode, String keyChar) {
    final var comp = component(id);
    if (!(comp.getFactory() instanceof InstanceFactory f) || f.getInstancePokerClass() == null) {
      throw new IllegalArgumentException("この部品は操作できません。");
    }
    final var state = new InstanceStateImpl(proj.getCircuitState(), comp);
    final var now = System.currentTimeMillis();
    var poker = pokers.get(comp);
    if (poker == null || "down".equals(kind)) {
      try {
        poker = f.getInstancePokerClass().getDeclaredConstructor().newInstance();
      } catch (ReflectiveOperationException e) {
        throw new IllegalStateException(e);
      }
      final var press = new MouseEvent(EVENT_SOURCE, MouseEvent.MOUSE_PRESSED, now, 0, x, y, 1, false);
      if (!poker.init(state, press)) throw new IllegalArgumentException("この部品は、この位置では操作できません。");
      pokers.put(comp, poker);
    }
    switch (kind) {
      case "down" -> poker.mousePressed(state, new MouseEvent(EVENT_SOURCE, MouseEvent.MOUSE_PRESSED, now, 0, x, y, 1, false));
      case "drag" -> poker.mouseDragged(state, new MouseEvent(EVENT_SOURCE, MouseEvent.MOUSE_DRAGGED, now, 0, x, y, 0, false));
      case "up" -> {
        poker.mouseReleased(state, new MouseEvent(EVENT_SOURCE, MouseEvent.MOUSE_RELEASED, now, 0, x, y, 1, false));
        // Keyboards and memories keep their poker for typing; buttons are done.
      }
      case "key" -> {
        final var ch = keyChar == null || keyChar.length() != 1 ? KeyEvent.CHAR_UNDEFINED : keyChar.charAt(0);
        poker.keyPressed(state, new KeyEvent(EVENT_SOURCE, KeyEvent.KEY_PRESSED, now, 0, keyCode, ch));
        if (ch != KeyEvent.CHAR_UNDEFINED) {
          poker.keyTyped(state, new KeyEvent(EVENT_SOURCE, KeyEvent.KEY_TYPED, now, 0, KeyEvent.VK_UNDEFINED, ch));
        }
        poker.keyReleased(state, new KeyEvent(EVENT_SOURCE, KeyEvent.KEY_RELEASED, now, 0, keyCode, ch));
      }
      default -> throw new IllegalArgumentException("操作の種類 " + kind + " がありません。");
    }
    settle();
  }

  private boolean hasClock() {
    final var cs = proj.getSimulator().getCircuitState();
    if (cs == null) return false;
    // findClocks returns null, not an empty list, for a circuit without clocks.
    final var clocks = ComponentSelector.findClocks(cs.getCircuit());
    return clocks != null && !clocks.isEmpty();
  }

  /**
   * Starts or stops auto ticking, sets the tick frequency, or runs ticks. A clock that is high and
   * low for one tick each completes one cycle in two ticks.
   */
  void clock(Boolean run, Double hz, Integer ticks) {
    final var sim = proj.getSimulator();
    if (hz != null) {
      if (hz <= 0 || hz > 4096) throw new IllegalArgumentException("tick の周波数は 0 より大きく 4096 Hz 以下にしてください。");
      sim.setTickFrequency(hz);
    }
    // Simulator asks for a clock in a Swing dialog when the circuit has none.
    if ((Boolean.TRUE.equals(run) || ticks != null) && !hasClock()) {
      throw new IllegalArgumentException("実行中の回路にクロックがありません。部品の一覧の「クロック」を配置してください。");
    }
    if (run != null) sim.setAutoTicking(run);
    if (ticks != null) {
      final var before = propagations;
      sim.tick(ticks);
      waitForPropagation(before);
      version++;
    }
  }

  void resetSimulation() {
    final var before = propagations;
    proj.getSimulator().reset();
    waitForPropagation(before);
    version++;
  }

  /**
   * Asks the simulator thread to propagate pending changes and waits until it reports done, as
   * the Swing canvas does after every user action.
   */
  private void settle() {
    final var before = propagations;
    if (proj.getSimulator().nudge()) waitForPropagation(before);
    version++;
  }

  private void waitForPropagation(int before) {
    final var deadline = System.currentTimeMillis() + 500;
    while (propagations == before && System.currentTimeMillis() < deadline) {
      try {
        Thread.sleep(2);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        return;
      }
    }
  }

  // ---------- rendering ----------

  byte[] componentImage(int id, double scale, boolean dark) throws IOException {
    return Render.component(component(id), proj.getCircuitState(), scale, dark);
  }

  /**
   * The component a tool would place at (0, 0): its image bounds relative to the location and a
   * PNG data URL. The client draws it under the cursor before the user clicks.
   */
  Map<String, Object> preview(String lib, String name, Map<?, ?> attrValues, double scale, boolean dark) throws IOException {
    final var cacheKey = lib + "|" + name + "|" + attrValues + "|" + scale + "|" + dark;
    final var cached = previews.get(cacheKey);
    if (cached != null) return cached;
    final var t = tool(lib, name);
    final var attrs = (AttributeSet) t.getAttributeSet().clone();
    if (attrValues != null) {
      for (final var e : attrValues.entrySet()) setAttr(attrs, (String) e.getKey(), String.valueOf(e.getValue()));
    }
    final var comp = t.getFactory().createComponent(Location.create(0, 0, true), attrs);
    final var g = Render.scratchGraphics();
    final var b = Render.visibleBounds(comp, g);
    g.dispose();
    final var m = new LinkedHashMap<String, Object>();
    m.put("img", List.of(b.getX(), b.getY(), b.getWidth(), b.getHeight()));
    byte[] png;
    try {
      png = Render.preview(comp, scale, dark);
    } catch (RuntimeException e) {
      // Pins, LEDs and displays store data in a circuit state even to draw; lend the current one.
      png = Render.component(comp, proj.getCircuitState(), scale, dark);
    }
    m.put("src", "data:image/png;base64," + java.util.Base64.getEncoder().encodeToString(png));
    previews.put(cacheKey, m);
    return m;
  }

  // Preview images by tool, attributes and scale; a tool's look does not change while it is open.
  private final Map<String, Map<String, Object>> previews = new HashMap<>();

  byte[] toolIcon(String lib, String name, boolean dark) throws IOException {
    return Render.icon(tool(lib, name), dark);
  }
}
