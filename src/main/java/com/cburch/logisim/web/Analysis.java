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
import com.cburch.logisim.analyze.model.Entry;
import com.cburch.logisim.analyze.model.Expression;
import com.cburch.logisim.analyze.model.Parser;
import com.cburch.logisim.analyze.model.ParserException;
import com.cburch.logisim.analyze.model.Var;
import com.cburch.logisim.circuit.Analyze;
import com.cburch.logisim.circuit.AnalyzeException;
import com.cburch.logisim.circuit.Circuit;
import com.cburch.logisim.file.LogisimFileActions;
import com.cburch.logisim.instance.StdAttr;
import com.cburch.logisim.proj.Project;
import com.cburch.logisim.std.gates.CircuitBuilder;
import com.cburch.logisim.std.wiring.Pin;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Truth tables and expressions: from a circuit, from a table typed by the user, or from
 * expressions; and building a circuit back from them.
 */
final class Analysis {
  private Analysis() {}

  /** Analyzes a circuit through its input and output pins, as Project > Analyze Circuit does. */
  static Map<String, Object> ofCircuit(Project proj, Circuit circuit) {
    // Logisim orders the columns by pin position; the table reads better in name order (x1, x2, x3).
    final var labels = Analyze.getPinLabels(circuit);
    final var order = nameOrder(labels.values());
    final var pinNames = new LinkedHashMap<com.cburch.logisim.instance.Instance, String>();
    labels.entrySet().stream()
        .sorted((a, b) -> order.compare(a.getValue(), b.getValue()))
        .forEach(e -> pinNames.put(e.getKey(), e.getValue()));
    final var ins = new ArrayList<Var>();
    final var outs = new ArrayList<Var>();
    for (final var e : pinNames.entrySet()) {
      final var width = e.getKey().getAttributeValue(StdAttr.WIDTH).getWidth();
      (Pin.FACTORY.isInputPin(e.getKey()) ? ins : outs).add(new Var(e.getValue(), width));
    }
    if (ins.isEmpty() || outs.isEmpty()) {
      throw new IllegalArgumentException("入力ピンと出力ピンを 1 つ以上置いてください。");
    }
    checkSize(ins, outs);
    final var model = model(ins, outs);
    model.setCurrentCircuit(proj, circuit);
    try {
      Analyze.computeExpression(model, circuit, pinNames);
    } catch (AnalyzeException e) {
      // Circuits with feedback or non-gate parts have no expression; simulate the table instead.
      Analyze.computeTable(model, proj, circuit, pinNames);
    }
    return doc(model);
  }

  /** Builds the model from output columns; each column lists rows 0..2^n-1 as 0, 1 or x. */
  static AnalyzerModel ofTable(List<String> inputs, List<String> outputs, List<String> columns) {
    final var model = model(vars(inputs), vars(outputs));
    final var table = model.getTruthTable();
    for (var col = 0; col < outputs.size(); col++) {
      final var text = columns.get(col);
      if (text.length() != table.getRowCount()) {
        throw new IllegalArgumentException(outputs.get(col) + " の行数が " + table.getRowCount() + " ではありません。");
      }
      final var values = new Entry[text.length()];
      for (var row = 0; row < values.length; row++) {
        values[row] = switch (text.charAt(row)) {
          case '1' -> Entry.ONE;
          case '0' -> Entry.ZERO;
          default -> Entry.DONT_CARE;
        };
      }
      table.setOutputColumn(col, values);
    }
    return model;
  }

  /** Builds the model from one expression per output; the inputs fix the column order. */
  static AnalyzerModel ofExpressions(List<String> inputs, Map<String, String> exprs) {
    final var outputs = new ArrayList<>(exprs.keySet());
    final var model = model(vars(inputs), vars(outputs));
    for (final var out : outputs) {
      final var text = exprs.get(out);
      try {
        model.getOutputExpressions().setExpression(out, Parser.parse(text, model), text);
      } catch (ParserException e) {
        throw new IllegalArgumentException(out + " の式を解釈できません: " + e.getMessage());
      }
    }
    return model;
  }

  /** Adds a circuit built from the model's expressions to the project. */
  static void build(Project proj, AnalyzerModel model, String name, boolean twoInputs, boolean nands) {
    Session.checkCircuitName(proj.getLogisimFile(), name, null);
    final var circuit = new Circuit(name, proj.getLogisimFile(), proj);
    // The textbook layout covers plain gates; two-input and NAND-only circuits keep Logisim's builder.
    final var xn = (twoInputs || nands)
        ? CircuitBuilder.build(circuit, model, twoInputs, nands)
        : TidyBuilder.build(proj.getLogisimFile(), circuit, model);
    xn.execute();
    proj.doAction(LogisimFileActions.addCircuit(circuit));
    proj.setCurrentCircuit(circuit);
  }

  static Map<String, Object> doc(AnalyzerModel model) {
    final var table = model.getTruthTable();
    final var outExprs = model.getOutputExpressions();
    final var ins = model.getInputs().bits;
    final var outs = model.getOutputs().bits;
    final var columns = new ArrayList<String>();
    for (var col = 0; col < outs.size(); col++) {
      final var sb = new StringBuilder();
      for (final var e : table.getOutputColumn(col)) {
        sb.append(e == Entry.ONE ? '1' : e == Entry.ZERO ? '0' : 'x');
      }
      columns.add(sb.toString());
    }
    final var exprs = new LinkedHashMap<String, Object>();
    for (final var out : outs) {
      final var m = new LinkedHashMap<String, Object>();
      m.put("expr", text(outExprs.getExpression(out)));
      outExprs.setMinimizedFormat(out, AnalyzerModel.FORMAT_SUM_OF_PRODUCTS);
      m.put("sop", text(outExprs.getMinimalExpression(out)));
      m.put("sopTex", tex(outExprs.getMinimalExpression(out)));
      outExprs.setMinimizedFormat(out, AnalyzerModel.FORMAT_PRODUCT_OF_SUMS);
      m.put("pos", text(outExprs.getMinimalExpression(out)));
      m.put("posTex", tex(outExprs.getMinimalExpression(out)));
      outExprs.setMinimizedFormat(out, AnalyzerModel.FORMAT_SUM_OF_PRODUCTS);
      exprs.put(out, m);
    }
    final var m = new LinkedHashMap<String, Object>();
    m.put("inputs", ins);
    m.put("outputs", outs);
    m.put("columns", columns);
    m.put("exprs", exprs);
    return m;
  }

  private static final java.util.regex.Pattern INDEXED = java.util.regex.Pattern.compile("^(.*?)(\\d+)$");

  /**
   * Column order for a set of pin names: by the letters, then by the trailing number. Numbers that
   * start at 1 count variables and go up (x1, x2, x3); numbers that start at 0 are bit positions and
   * go down, most significant first (A1, A0), as an addition table is written.
   */
  static java.util.Comparator<String> nameOrder(java.util.Collection<String> names) {
    final var minIndex = new java.util.HashMap<String, Long>();
    for (final var n : names) {
      final var m = INDEXED.matcher(n);
      if (m.matches()) minIndex.merge(m.group(1), Long.parseLong(m.group(2)), Math::min);
    }
    return (a, b) -> {
      final var ma = INDEXED.matcher(a);
      final var mb = INDEXED.matcher(b);
      final var pa = ma.matches() ? ma.group(1) : a;
      final var pb = mb.matches() ? mb.group(1) : b;
      final var c = pa.compareTo(pb);
      if (c != 0) return c;
      if (!ma.matches() || !mb.matches()) return Boolean.compare(ma.matches(), mb.matches());
      final var ia = Long.parseLong(ma.group(2));
      final var ib = Long.parseLong(mb.group(2));
      return minIndex.getOrDefault(pa, 1L) == 0 ? Long.compare(ib, ia) : Long.compare(ia, ib);
    };
  }

  private static String text(Expression e) {
    return e == null ? "" : e.toString(Expression.Notation.MATHEMATICAL);
  }

  private static String tex(Expression e) {
    return e == null ? "" : e.toString(Expression.Notation.LATEX);
  }

  private static AnalyzerModel model(List<Var> ins, List<Var> outs) {
    checkSize(ins, outs);
    final var model = new AnalyzerModel();
    model.setVariables(ins, outs);
    // Without this, a truth-table update drops a typed expression in favor of the minimal one.
    model.getOutputExpressions().enableUpdates();
    return model;
  }

  private static List<Var> vars(List<String> names) {
    final var out = new ArrayList<Var>();
    for (final var n : names) out.add(new Var(n, 1));
    return out;
  }

  // The client lists every row; 2^12 rows is the most a table on the page stays readable at.
  private static final int MAX_WEB_INPUTS = 12;

  private static void checkSize(List<Var> ins, List<Var> outs) {
    var bits = 0;
    for (final var v : ins) bits += v.width;
    if (bits > MAX_WEB_INPUTS) throw new IllegalArgumentException("入力は " + MAX_WEB_INPUTS + " ビットまでです。");
    if (outs.isEmpty()) throw new IllegalArgumentException("出力を 1 つ以上指定してください。");
  }
}
