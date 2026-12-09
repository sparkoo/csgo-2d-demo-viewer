const interactiveTargets = 'button, input, select, textarea, a[href], summary, [role="button"], [role="slider"]';

export function listenForPlaybackShortcut(eventTarget, togglePlayback) {
  function handleKeyDown(event) {
    if (event.key !== " " || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const target = event.target;
    if (target?.isContentEditable || target?.closest?.(interactiveTargets)) return;

    event.preventDefault();
    if (!event.repeat) togglePlayback();
  }

  eventTarget.addEventListener("keydown", handleKeyDown);
  return () => eventTarget.removeEventListener("keydown", handleKeyDown);
}
