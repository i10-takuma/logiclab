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
import com.cburch.logisim.analyze.model.Expression;
import com.cburch.logisim.circuit.Circuit;
import com.cburch.logisim.circuit.CircuitMutation;
import com.cburch.logisim.circuit.Wire;
import com.cburch.logisim.comp.Component;
import com.cburch.logisim.data.AttributeSet;
import com.cburch.logisim.data.Location;
import com.cburch.logisim.file.LogisimFile;
import com.cburch.logisim.tools.AddTool;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

/**
 * Builds a circuit from expressions in the layout of a hand-drawn textbook diagram.
 *
 * <p>Input pins sit on the left. A variable used once gets its pin on the line of that use, with a
 * NOT gate inline when it is negated. A variable used more often gets a pin in a header row at the
 * top and a vertical rail, plus a negated rail behind an inline NOT gate when needed; the first
 * header row takes the rightmost rail, so no header line crosses a rail. Each output is a tree of
 * gates growing to the left: children
 * are stacked top to bottom and the parent sits at their middle. Every input to a gate, a rail
 * tap or a child gate, owns a horizontal band, so no wire runs over a gate. Wires from children
 * to a parent take vertical tracks nested so that they never cross; only the rails are crossed,
 * which carries no connection in Logisim.
 */
final class TidyBuilder {
  private static final int LANE = 20;       // height of a band for one input line
  private static final int GAP = 10;        // space between the blocks of sibling gates
  private static final int PIN_X = 40;      // connection point of the input pins
  private static final int NOT_LEN = 30;    // length of a NOT gate from input to output
  private static final int HEAD_TOP = 40;   // first header row
  private static final int ROW = 30;        // distance between header rows
  private static final int RAILS_LEFT = 140; // left of the rails; inline NOT gates of single uses fit before it

  private final LogisimFile file;
  private final CircuitMutation xn;
  private final List<String> inputs;
  private final Map<String, Integer> railX = new LinkedHashMap<>();
  private final Map<String, TreeSet<Integer>> taps = new LinkedHashMap<>();
  private final java.util.Set<String> single = new java.util.HashSet<>();

  /** A gate, a literal (a variable or its complement) or a constant. */
  private static final class Node {
    String gate;          // tool name in the Gates library; null for a literal or a constant
    String var;           // literal
    boolean neg;          // literal is the complement
    int constant = -1;    // 0 or 1 for a constant
    final List<Node> kids = new ArrayList<>();
    // Layout: block spans [top, bottom); out is the y of the output (a gate) or of the band.
    int top;
    int bottom;
    int outY;

    boolean isLeaf() {
      return gate == null;
    }
  }

  private TidyBuilder(LogisimFile file, Circuit circ, List<String> inputs) {
    this.file = file;
    this.xn = new CircuitMutation(circ);
    this.inputs = inputs;
  }

  static CircuitMutation build(LogisimFile file, Circuit circ, AnalyzerModel model) {
    final var b = new TidyBuilder(file, circ, model.getInputs().bits);
    final var roots = new ArrayList<Node>();
    final var outs = model.getOutputs().bits;
    for (final var out : outs) roots.add(toNode(model.getOutputExpressions().getExpression(out)));
    b.layout(roots, outs);
    return b.xn;
  }

  // ---------- expression to tree ----------

  private static Node toNode(Expression e) {
    if (e == null) return constant(0);
    return e.visit(new Expression.Visitor<Node>() {
      @Override
      public Node visitVariable(String name) {
        final var n = new Node();
        n.var = name;
        return n;
      }

      @Override
      public Node visitConstant(int value) {
        return constant(value);
      }

      @Override
      public Node visitNot(Expression a) {
        final var k = a.visit(this);
        if (k.var != null && !k.neg) {
          final var n = new Node();
          n.var = k.var;
          n.neg = true;
          return n;
        }
        // A negated gate is drawn as one gate with a bubble, as a textbook does.
        final var bubbled = k.gate == null ? null : switch (k.gate) {
          case "AND Gate" -> "NAND Gate";
          case "OR Gate" -> "NOR Gate";
          case "XOR Gate" -> "XNOR Gate";
          default -> null;
        };
        if (bubbled != null) {
          k.gate = bubbled;
          return k;
        }
        return gate("NOT Gate", k);
      }

      @Override
      public Node visitAnd(Expression a, Expression b) {
        return flat("AND Gate", a.visit(this), b.visit(this));
      }

      @Override
      public Node visitOr(Expression a, Expression b) {
        return flat("OR Gate", a.visit(this), b.visit(this));
      }

      @Override
      public Node visitXor(Expression a, Expression b) {
        // XOR stays binary: Logisim's many-input XOR has its own parity option.
        return gate("XOR Gate", a.visit(this), b.visit(this));
      }

      @Override
      public Node visitXnor(Expression a, Expression b) {
        return gate("XNOR Gate", a.visit(this), b.visit(this));
      }

      @Override
      public Node visitEq(Expression a, Expression b) {
        return gate("XNOR Gate", a.visit(this), b.visit(this));
      }
    });
  }

  private static Node constant(int v) {
    final var n = new Node();
    n.constant = v;
    return n;
  }

  private static Node gate(String name, Node... kids) {
    final var n = new Node();
    n.gate = name;
    n.kids.addAll(List.of(kids));
    return n;
  }

  /** Merges nested gates of the same kind: (a + b) + c becomes one OR gate with three inputs. */
  private static Node flat(String name, Node a, Node b) {
    final var n = new Node();
    n.gate = name;
    for (final var k : List.of(a, b)) {
      if (name.equals(k.gate)) n.kids.addAll(k.kids);
      else n.kids.add(k);
    }
    return n;
  }

  // ---------- components ----------

  private AddTool tool(String lib, String name) {
    final var t = file.getLibrary(lib).getTool(name);
    if (!(t instanceof AddTool at)) throw new IllegalStateException(lib + "/" + name);
    return at;
  }

  private Component create(String lib, String name, int x, int y, Map<String, String> attrValues) {
    final var t = tool(lib, name);
    final var attrs = (AttributeSet) t.getAttributeSet().clone();
    for (final var e : attrValues.entrySet()) {
      final var a = attrs.getAttribute(e.getKey());
      if (a != null) setValue(attrs, a, e.getValue());
    }
    return t.getFactory().createComponent(Location.create(x, y, true), attrs);
  }

  @SuppressWarnings("unchecked")
  private static <V> void setValue(AttributeSet attrs, com.cburch.logisim.data.Attribute<V> a, String v) {
    attrs.setValue(a, a.parse(v));
  }

  private Component gateAt(Node n, int x, int y) {
    final var attrs = new LinkedHashMap<String, String>();
    if (!"NOT Gate".equals(n.gate)) {
      attrs.put("inputs", String.valueOf(Math.max(2, n.kids.size())));
      attrs.put("size", "50");
    }
    return create("Gates", n.gate, x, y, attrs);
  }

  /** Offsets of a gate's inputs from its output, top to bottom, and of its body top and bottom. */
  private record Shape(int inDx, int[] inDy, int bodyTop, int bodyBottom) {}

  private Shape shape(Node n) {
    final var c = gateAt(n, 0, 0);
    final var ys = new ArrayList<Integer>();
    var inDx = 0;
    for (final var e : c.getEnds()) {
      if (!e.isInput()) continue;
      ys.add(e.getLocation().getY());
      inDx = e.getLocation().getX();
    }
    ys.sort(null);
    final var b = c.getBounds();
    return new Shape(inDx, ys.stream().mapToInt(Integer::intValue).toArray(), b.getY(), b.getY() + b.getHeight());
  }

  private void wire(int x1, int y1, int x2, int y2) {
    if (x1 != x2 || y1 != y2) xn.add(Wire.create(Location.create(x1, y1, true), Location.create(x2, y2, true)));
  }

  // ---------- layout ----------

  private static String railKey(String var, boolean neg) {
    return (neg ? "~" : "") + var;
  }

  private static void count(Node n, Map<String, Integer> uses, java.util.Set<String> neg) {
    if (n.var != null) {
      uses.merge(n.var, 1, Integer::sum);
      if (n.neg) neg.add(n.var);
    }
    for (final var k : n.kids) count(k, uses, neg);
  }

  private void layout(List<Node> roots, List<String> outs) {
    final var uses = new java.util.HashMap<String, Integer>();
    final var negated = new java.util.HashSet<String>();
    for (final var r : roots) count(r, uses, negated);
    final var multi = new ArrayList<String>();
    for (final var v : inputs) {
      if (uses.getOrDefault(v, 0) == 1) single.add(v);
      else multi.add(v);
    }

    // Rails of multi-use variables, assigned right to left so the first header row is rightmost.
    var x = RAILS_LEFT;
    final var negAt = new LinkedHashMap<String, Integer>();
    for (var k = multi.size() - 1; k >= 0; k--) {
      final var v = multi.get(k);
      railX.put(railKey(v, false), x);
      taps.put(railKey(v, false), new TreeSet<>());
      if (negated.contains(v)) {
        negAt.put(v, x + 20);
        railX.put(railKey(v, true), x + 20 + NOT_LEN + 10);
        taps.put(railKey(v, true), new TreeSet<>());
        x += 20 + NOT_LEN + 10 + 30;
      } else {
        x += 30;
      }
    }
    final var railsRight = x;
    final var bodyTop = multi.isEmpty() ? HEAD_TOP : HEAD_TOP + ROW * multi.size() + 10;

    // Vertical pass: stack the output trees.
    var top = bodyTop;
    for (final var r : roots) {
      measure(r, top);
      top = r.bottom + 3 * GAP;
    }

    // Horizontal pass: align every output gate on one column, far enough right for the widest tree.
    var widest = 0;
    for (final var r : roots) widest = Math.max(widest, width(r));
    final var rootX = snap(railsRight + 20 + widest);
    final var outX = rootX + 40;
    for (var i = 0; i < roots.size(); i++) {
      final var r = roots.get(i);
      final int srcX = place(r, rootX);
      wire(srcX, r.outY, outX, r.outY);
      xn.add(create("Wiring", "Pin", outX, r.outY, Map.of(
          "type", "output", "facing", "west", "appearance", "NewPins", "label", outs.get(i))));
    }

    // Header rows: pin, a junction on the rail, then the NOT gate feeding the negated rail.
    for (var k = 0; k < multi.size(); k++) {
      final var v = multi.get(k);
      final var y = HEAD_TOP + ROW * k;
      xn.add(inputPin(PIN_X, y, v));
      final var plain = railKey(v, false);
      final int tx = railX.get(plain);
      final var hasNeg = negAt.containsKey(v);
      if (taps.get(plain).isEmpty() && !hasNeg) continue;
      wire(PIN_X, y, tx, y);
      rail(tx, y, taps.get(plain));
      if (hasNeg) {
        final int notIn = negAt.get(v);
        final int nx = railX.get(railKey(v, true));
        wire(tx, y, notIn, y);
        xn.add(create("Gates", "NOT Gate", notIn + NOT_LEN, y, Map.of()));
        wire(notIn + NOT_LEN, y, nx, y);
        rail(nx, y, taps.get(railKey(v, true)));
      }
    }
  }

  private Component inputPin(int x, int y, String label) {
    return create("Wiring", "Pin", x, y, Map.of("type", "input", "appearance", "NewPins", "label", label));
  }

  /** A rail split at each tap, so every tap is a junction of wire ends. */
  private void rail(int x, int y0, TreeSet<Integer> ys) {
    var prev = y0;
    for (final int y : ys) {
      wire(x, prev, x, y);
      prev = y;
    }
  }

  private static int snap(int v) {
    return (v + 9) / 10 * 10;
  }

  /** Sets top, bottom and outY of n and its subtree, starting at the given top. */
  private void measure(Node n, int top) {
    if (n.isLeaf()) {
      n.top = top;
      n.bottom = top + LANE;
      n.outY = top + LANE / 2;
      return;
    }
    final var s = shape(n);
    if (n.kids.stream().allMatch(Node::isLeaf) && n.kids.size() == s.inDy().length) {
      // Inputs only: put each input line on its gate terminal, so the lines run straight.
      n.top = top;
      n.outY = snap(top - s.bodyTop());
      for (var i = 0; i < n.kids.size(); i++) {
        final var k = n.kids.get(i);
        k.outY = n.outY + s.inDy()[i];
        k.top = k.outY - LANE / 2;
        k.bottom = k.outY + LANE / 2;
      }
      n.bottom = Math.max(n.outY + s.bodyBottom(), n.kids.get(n.kids.size() - 1).bottom);
      return;
    }
    var shift = 0;
    for (var pass = 0; pass < 2; pass++) {
      var cursor = top + shift;
      for (final var k : n.kids) {
        measure(k, cursor);
        cursor = k.bottom + GAP;
      }
      final var first = n.kids.get(0).outY;
      final var last = n.kids.get(n.kids.size() - 1).outY;
      n.outY = (first + last) / 20 * 10;
      // A gate taller than its children's bands would stick out above the block: push them down.
      final var over = top - (n.outY + s.bodyTop());
      if (over <= 0 || pass == 1) {
        n.top = top;
        n.bottom = Math.max(cursor - GAP, n.outY + s.bodyBottom());
        return;
      }
      shift = snap(over);
    }
  }

  /** Horizontal extent of a subtree, from its leftmost child output to its own output. */
  private int width(Node n) {
    if (n.isLeaf()) return n.constant >= 0 ? 20 : 0;
    final var s = shape(n);
    var kids = 0;
    for (final var k : n.kids) kids = Math.max(kids, width(k));
    return -s.inDx() + channel(n, s) + kids;
  }

  /** Width of the track area between a gate's inputs and its children's outputs. */
  private int channel(Node n, Shape s) {
    var up = 0;
    var down = 0;
    for (var i = 0; i < n.kids.size(); i++) {
      final var ty = n.outY + s.inDy()[i];
      if (n.kids.get(i).outY < ty) up++;
      else if (n.kids.get(i).outY > ty) down++;
    }
    return 10 * (Math.max(up, down) + 1) + 10;
  }

  /**
   * Places a subtree with its output at x and returns the x where the wire to its parent starts:
   * the gate output, the rail of a literal, or the output of a constant.
   */
  private int place(Node n, int x) {
    if (n.var != null) {
      if (single.contains(n.var)) {
        xn.add(inputPin(PIN_X, n.outY, n.var));
        if (!n.neg) return PIN_X;
        wire(PIN_X, n.outY, PIN_X + 20, n.outY);
        xn.add(create("Gates", "NOT Gate", PIN_X + 20 + NOT_LEN, n.outY, Map.of()));
        return PIN_X + 20 + NOT_LEN;
      }
      final var key = railKey(n.var, n.neg);
      taps.get(key).add(n.outY);
      return railX.get(key);
    }
    if (n.constant >= 0) {
      xn.add(create("Wiring", "Constant", x, n.outY, Map.of("value", "0x" + n.constant)));
      return x;
    }
    final var s = shape(n);
    xn.add(gateAt(n, x, n.outY));
    final var inX = x + s.inDx();
    final var kidX = inX - channel(n, s);
    // Track ranks: the upper child nearest the top and the lower child nearest the bottom take the
    // track next to the gate, the next ones move left; nested so no two routes cross.
    final var count = n.kids.size();
    final var rank = new int[count];
    var r = 0;
    for (var i = 0; i < count; i++) if (n.kids.get(i).outY < n.outY + s.inDy()[i]) rank[i] = r++;
    r = 0;
    for (var i = count - 1; i >= 0; i--) if (n.kids.get(i).outY > n.outY + s.inDy()[i]) rank[i] = r++;
    for (var i = 0; i < count; i++) {
      final var k = n.kids.get(i);
      final var sx = place(k, kidX);
      final var sy = k.outY;
      final var ty = n.outY + s.inDy()[i];
      if (sy == ty) {
        wire(sx, sy, inX, ty);
      } else {
        final var tx = inX - 10 * (rank[i] + 1);
        wire(sx, sy, tx, sy);
        wire(tx, sy, tx, ty);
        wire(tx, ty, inX, ty);
      }
    }
    return x;
  }
}
