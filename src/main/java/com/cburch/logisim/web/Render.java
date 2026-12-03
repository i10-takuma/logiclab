/*
 * Logisim-evolution - digital logic design tool and simulator
 * Copyright by the Logisim-evolution developers
 *
 * https://github.com/logisim-evolution/
 *
 * This is free software released under GNU GPLv3 license
 */

package com.cburch.logisim.web;

import com.cburch.logisim.circuit.CircuitState;
import com.cburch.logisim.comp.Component;
import com.cburch.logisim.comp.ComponentDrawContext;
import com.cburch.logisim.data.Bounds;
import com.cburch.logisim.tools.AddTool;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import javax.imageio.ImageIO;
import javax.swing.JPanel;

/** Draws components and tool icons with Logisim's own painters into transparent PNG images. */
final class Render {
  // Some painters measure text through the destination component, so it must not be null.
  private static final JPanel DEST = new JPanel();
  // Extra space around the bounds for strokes and pin dots that the painters draw outside them.
  private static final int MARGIN = 3;
  private static final int ICON_SIZE = 16;
  private static final int ICON_SCALE = 3;

  private Render() {}

  static Graphics2D scratchGraphics() {
    return new BufferedImage(1, 1, BufferedImage.TYPE_INT_ARGB).createGraphics();
  }

  /** Bounds including the label, plus the margin; the client places the image at these. */
  static Bounds visibleBounds(Component comp, Graphics g) {
    return comp.getBounds(g).expand(MARGIN);
  }

  static byte[] component(Component comp, CircuitState state, double scale) throws IOException {
    final var scratch = scratchGraphics();
    final var b = visibleBounds(comp, scratch);
    scratch.dispose();
    final var w = (int) Math.ceil(b.getWidth() * scale);
    final var h = (int) Math.ceil(b.getHeight() * scale);
    final var img = new BufferedImage(Math.max(w, 1), Math.max(h, 1), BufferedImage.TYPE_INT_ARGB);
    final var g = smooth(img.createGraphics());
    g.scale(scale, scale);
    g.translate(-b.getX(), -b.getY());
    final var ctx = new ComponentDrawContext(DEST, state.getCircuit(), state, g, g);
    ctx.setShowState(true);
    ctx.setShowColor(true);
    comp.draw(ctx);
    g.dispose();
    return png(img);
  }

  /** Draws a component that is not in any circuit, so it has no simulation state to show. */
  static byte[] preview(Component comp, double scale) throws IOException {
    final var scratch = scratchGraphics();
    final var b = visibleBounds(comp, scratch);
    scratch.dispose();
    final var img = new BufferedImage(
        Math.max(1, (int) Math.ceil(b.getWidth() * scale)),
        Math.max(1, (int) Math.ceil(b.getHeight() * scale)), BufferedImage.TYPE_INT_ARGB);
    final var g = smooth(img.createGraphics());
    g.scale(scale, scale);
    g.translate(-b.getX(), -b.getY());
    final var ctx = new ComponentDrawContext(DEST, null, null, g, g);
    ctx.setShowState(false);
    comp.draw(ctx);
    g.dispose();
    return png(img);
  }

  static byte[] icon(AddTool tool) throws IOException {
    final var size = ICON_SIZE * ICON_SCALE;
    final var img = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
    final var g = smooth(img.createGraphics());
    g.scale(ICON_SCALE, ICON_SCALE);
    final var ctx = new ComponentDrawContext(DEST, null, null, g, g);
    tool.paintIcon(ctx, 0, 0);
    g.dispose();
    return png(img);
  }

  private static Graphics2D smooth(Graphics2D g) {
    g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
    g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
    g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
    return g;
  }

  private static byte[] png(BufferedImage img) throws IOException {
    final var out = new ByteArrayOutputStream();
    ImageIO.write(img, "png", out);
    return out.toByteArray();
  }
}
