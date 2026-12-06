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

  /**
   * Draws a component with its current state. With dark, the gray pixels (lines, text, body fills)
   * are inverted for a dark canvas and colored pixels keep their color, so LEDs show their real
   * color. Display parts (std.io) also keep light pixels, so a white LED stays white.
   */
  static byte[] component(Component comp, CircuitState state, double scale, boolean dark) throws IOException {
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
    if (dark) toDark(img, comp.getFactory().getClass().getPackageName().equals("com.cburch.logisim.std.io"));
    return png(img);
  }

  // Channel spread below which a pixel counts as gray; anti-aliased black lines stay below it.
  private static final int GRAY_SPREAD = 24;

  private static void toDark(BufferedImage img, boolean keepLight) {
    for (var y = 0; y < img.getHeight(); y++) {
      for (var x = 0; x < img.getWidth(); x++) {
        final var argb = img.getRGB(x, y);
        final var r = (argb >> 16) & 0xff;
        final var g = (argb >> 8) & 0xff;
        final var b = argb & 0xff;
        if (Math.max(r, Math.max(g, b)) - Math.min(r, Math.min(g, b)) >= GRAY_SPREAD) continue;
        if (keepLight && r + g + b >= 3 * 128) continue;
        img.setRGB(x, y, (argb & 0xff000000) | (~argb & 0x00ffffff));
      }
    }
  }

  /** Draws a component that is not in any circuit, so it has no simulation state to show. */
  static byte[] preview(Component comp, double scale, boolean dark) throws IOException {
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
    if (dark) toDark(img, comp.getFactory().getClass().getPackageName().equals("com.cburch.logisim.std.io"));
    return png(img);
  }

  static byte[] icon(AddTool tool, boolean dark) throws IOException {
    final var size = ICON_SIZE * ICON_SCALE;
    final var img = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
    final var g = smooth(img.createGraphics());
    g.scale(ICON_SCALE, ICON_SCALE);
    final var ctx = new ComponentDrawContext(DEST, null, null, g, g);
    tool.paintIcon(ctx, 0, 0);
    g.dispose();
    if (dark) toDark(img, false);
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
