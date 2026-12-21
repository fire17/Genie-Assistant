"""Check both the visible inbox dock and its Android touch targets."""
import time


def inbox_ready(view):
    """Require a real list and its native controls, whichever renderer owns rows."""
    panels = view['panels']
    geometry = view.get('dragList')
    if geometry is None:
        return bool(panels.get('contacts'))
    # A duplicate native scroll target would take over the drag gesture.
    return bool(panels.get('header') and panels.get('search') and not panels.get('contacts')
                and len(geometry) == 2 and geometry[1] >= geometry[0] > 0)


def search_dock(sample, typing, evidence):
    # Panel stats and WebView layout can come from different compositor frames.
    # Record skew, refuse a sustained split and require two matching samples.
    started = time.monotonic()
    split = previous = None
    evidence.update(splitSamples=0, longestObservedSplitMs=0)
    while time.monotonic() - started < 10:
        view = sample()
        now = time.monotonic()
        panels = view['panels']
        visible = bool(view['dock'][2])
        native = bool(panels.get('dock'))
        evidence.update(typing=view['typing'], dock=visible, nativeDock=native,
                        contacts=bool(panels.get('contacts')), dragList=view.get('dragList'))
        if visible != native:
            split = now if split is None else split
            evidence['splitSamples'] += 1
            elapsed = now - split
            evidence['longestObservedSplitMs'] = max(evidence['longestObservedSplitMs'], round(elapsed * 1000))
            if elapsed >= .35:
                raise AssertionError('Dock and native touch targets stayed out of sync')
        else:
            split = None
        if inbox_ready(view) and view['typing'] == typing and visible == native == (not typing):
            geometry = (view['line'], view['inbox'], view['dock'], view.get('keyboardEdge'), view.get('dragList'))
            if geometry == previous:
                evidence['confirmedMs'] = round((now - started) * 1000)
                return view
            previous = geometry
            time.sleep(.35)
        else:
            previous = None
            time.sleep(.09 if split is not None else .18)
    raise AssertionError('Search keyboard and native inbox did not settle together')
