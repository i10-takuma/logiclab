/*
 * Logisim-evolution - digital logic design tool and simulator
 * Copyright by the Logisim-evolution developers
 *
 * https://github.com/logisim-evolution/
 *
 * This is free software released under GNU GPLv3 license
 */

package com.cburch.logisim.gui.theme;

import com.formdev.flatlaf.FlatDarkLaf;

/**
 * Dark theme built from the Kentou UI kit tokens (KentouDarkLaf.properties).
 *
 * <p>The class name must contain "Dark": AppPreferences.isDarkTheme() decides the canvas and
 * signal colors from it.
 */
public class KentouDarkLaf extends FlatDarkLaf {
  public static final String NAME = "見当 (暗)";

  public static boolean setup() {
    return setup(new KentouDarkLaf());
  }

  public static void installLafInfo() {
    installLafInfo(NAME, KentouDarkLaf.class);
  }

  @Override
  public String getName() {
    return NAME;
  }
}
