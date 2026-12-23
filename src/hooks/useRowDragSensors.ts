import { MouseSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";

// A quick swipe scrolls. Holding still first lifts the row.
export function useRowDragSensors() {
  return useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );
}
