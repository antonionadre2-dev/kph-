export type Rectangle = { left: number; right: number; top: number; bottom: number; width: number; height: number };

/** A floating helper never owns the space of a form control or its submit action. */
export function launcherIntersectsControls(launcher: Rectangle, controls: readonly Rectangle[]): boolean {
  return controls.some(control => control.width > 0 && control.height > 0
    && launcher.left < control.right && launcher.right > control.left
    && launcher.top < control.bottom && launcher.bottom > control.top);
}
