/*
 * Logisim-evolution - digital logic design tool and simulator
 * Copyright by the Logisim-evolution developers
 *
 * https://github.com/logisim-evolution/
 *
 * This is free software released under GNU GPLv3 license
 */

package com.cburch.logisim.gui.theme;

import com.formdev.flatlaf.FlatLightLaf;

/** Light theme built from the Kentou UI kit tokens (KentouLightLaf.properties). */
public class KentouLightLaf extends FlatLightLaf {
  public static final String NAME = "見当 (明)";

  public static boolean setup() {
    return setup(new KentouLightLaf());
  }

  public static void installLafInfo() {
    installLafInfo(NAME, KentouLightLaf.class);
  }

  @Override
  public String getName() {
    return NAME;
  }
}
