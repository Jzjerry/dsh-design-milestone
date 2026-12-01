// Commit identities stay discrete, but the viewport can move a fraction of a
// column per frame. A category scale would round every small wheel/pan delta.
export function commitViewport(labels) {
  const min = -0.5, max = Math.max(0, labels.length - 1) + 0.5;
  return {
    limits: { min, max, minRange: 1 },
    axis: {
      type: 'linear', min, max, bounds: 'data',
      afterBuildTicks(scale) {
        const first = Math.max(0, Math.ceil(scale.min));
        const last = Math.min(labels.length - 1, Math.floor(scale.max));
        // Keep ticks anchored to column zero while dragging; never measure
        // thousands of hash labels just to discard almost all of them.
        const stride = Math.max(1, Math.ceil((last - first + 1) / 6));
        scale.ticks = [];
        for (let i = Math.ceil(first / stride) * stride; i <= last; i += stride) scale.ticks.push({ value: i });
      },
    },
    tickLabel: value => labels[value],
  };
}

export function viewportGestures(limits, onChange, onPanStart) {
  return {
    limits,
    pan: {
      enabled: true,
      mode: 'xy',
      threshold: 5,
      ...(onPanStart ? { onPanStart } : {}),
      onPanComplete: onChange,
    },
    zoom: { mode: 'xy', wheel: { enabled: true, speed: 0.08 }, onZoomComplete: onChange },
  };
}
