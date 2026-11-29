"""In the app's own 3D mode: does the browser still find every table pin under the pointer, at the steepest lean and
from every side, and does the pointer take the right shape over a model, a shaft, a wire, a pin's point and the
raise handle (and lose it again back in 2D)?

    python tools/probes/pointer_3d.py http://127.0.0.1:5197 <project folder>

It reads the project folder and never writes to it.
"""
import json
import sys

from playwright.sync_api import sync_playwright

from common import open_project, read_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL = sys.argv[1]
BOARD, PROGRAMS = read_project(sys.argv[2])
fails = []


def check(what, ok, detail=""):
    print(("ok    " if ok else "FAIL  ") + what + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(what)


# Every pin drawn on the table that's in view: is it what's under the pointer at its own middle?
PINS = """() => {
  const canvas = document.querySelector('.canvas').getBoundingClientRect();
  let seen = 0, found = 0; const missed = [];
  for (const pin of document.querySelectorAll('.board [data-pin]')) {
    if (pin.closest('.unshown')) continue;
    const dot = pin.querySelector('circle:last-of-type') ?? pin;
    const r = dot.getBoundingClientRect();
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    if (x < canvas.left + 4 || x > canvas.right - 4 || y < canvas.top + 4 || y > canvas.bottom - 4) continue;
    if (r.width < 1 || r.height < 1) continue;
    seen++;
    // Any pin drawn at that very spot will do: two parts' pins can sit on one point (one battery on top of another).
    const under = document.elementsFromPoint(x, y).map((e) => e.closest('[data-pin]')).filter(Boolean);
    if (under.includes(pin)) found++; else if (missed.length < 3) missed.push(pin.dataset.pin ?? '?');
  }
  return { seen, found, missed };
}"""
CURSOR = "([x, y]) => { const e = document.elementFromPoint(x, y); return e ? getComputedStyle(e).cursor : null; }"
HOVER = "() => document.querySelector('.canvas')?.dataset.hover ?? null"

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True)
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    open_project(page, URL, BOARD, PROGRAMS, wait_ms=2000)
    box = page.locator(".canvas").first.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.keyboard.press("3")
    page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
    page.wait_for_timeout(1500)
    page.keyboard.press("t")  # the 2D drawing traced: every pin is on the table again
    page.wait_for_timeout(600)

    def orbit(dx, dy):
        x0, y0 = box["x"] + box["width"] * 0.92, box["y"] + box["height"] * 0.9
        page.mouse.move(x0, y0)
        page.mouse.down()
        steps = 12
        for i in range(1, steps + 1):
            page.mouse.move(x0 + dx * i / steps, y0 + dy * i / steps)
            page.wait_for_timeout(16)
        page.mouse.up()
        page.wait_for_timeout(350)

    r = page.evaluate(PINS)
    check("as the board first leans back, every pin in view is found under the pointer", r["seen"] > 20 and r["found"] == r["seen"], json.dumps(r))
    # Leaning as far as it goes (dragging up past the limit), then round from every side, in and out.
    orbit(0, -500)
    for turn in range(8):
        r = page.evaluate(PINS)
        check(f"at the steepest lean, turned {turn} eighths round", r["seen"] > 10 and r["found"] == r["seen"], json.dumps(r))
        orbit(-150, 0)
    for wheel, name in [(-600, "zoomed in"), (900, "zoomed out")]:
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.wheel(0, wheel)
        page.wait_for_timeout(500)
        r = page.evaluate(PINS)
        check(f"â€¦and {name}", r["seen"] > 5 and r["found"] == r["seen"], json.dumps(r))
    check("no page errors while turning", not errors, str(errors[:2]))
    ctx.close()

    # The pointer's shape, on a fresh page (the view as it opens).
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    page = ctx.new_page()
    open_project(page, URL, BOARD, PROGRAMS, wait_ms=2000)
    box = page.locator(".canvas").first.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.keyboard.press("3")
    page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
    page.wait_for_timeout(2000)
    want = {"grab": "grab", "work": "pointer", "wire": "pointer", "pad": "crosshair", "lift": "ns-resize"}
    seen = {}
    # Sweep the board for each kind of thing a press can do, and read the pointer's shape there.
    for gy in range(12, 88, 2):
        for gx in range(6, 74, 1):
            x, y = box["x"] + box["width"] * gx / 100, box["y"] + box["height"] * gy / 100
            page.mouse.move(x, y)
            hover = page.evaluate(HOVER)
            if hover and hover not in seen:
                page.wait_for_timeout(60)
                if page.evaluate(HOVER) == hover:
                    seen[hover] = (x, y, page.evaluate(CURSOR, [x, y]))
        if all(k in seen for k in ("grab", "work", "wire", "pad")):
            break
    for kind in ("grab", "work", "wire", "pad"):
        got = seen.get(kind)
        check(f"over something a press would {kind}, the pointer is '{want[kind]}'", got is not None and got[2] == want[kind], str(got))
    # Off everything, it's the board's own again.
    page.mouse.move(box["x"] + 20, box["y"] + box["height"] - 200)
    page.wait_for_timeout(120)
    empty = page.evaluate(CURSOR, [box["x"] + 20, box["y"] + box["height"] - 200])
    check("over empty table, the pointer is the board's own", page.evaluate(HOVER) is None and empty not in ("grab", "pointer", "crosshair", "ns-resize"), str(empty))
    # The raise handle: over a selected model.
    if "grab" in seen:
        gx, gy, _ = seen["grab"]
        page.mouse.click(gx, gy)
        page.wait_for_timeout(500)
        found = None
        for dy in range(10, 200, 4):
            for dx in (-12, -6, 0, 6, 12):
                page.mouse.move(gx + dx, gy - dy)
                if page.evaluate(HOVER) == "lift":
                    found = (gx + dx, gy - dy, page.evaluate(CURSOR, [gx + dx, gy - dy]))
                    break
            if found:
                break
        check("over the raise handle, the pointer is 'ns-resize'", found is not None and found[2] == "ns-resize", str(found))
        # Pointing at the model again, then back to 2D with the pointer still there: nothing of the 3D shape is left.
        # The place it was first found at is its top edge, where the handle now stands over it: a little further
        # down it, clear of the handle, it's the model that's pointed at.
        again = None
        for dy in range(0, 90, 4):
            page.mouse.move(gx, gy + dy - 1)
            page.mouse.move(gx, gy + dy)
            page.wait_for_timeout(120)
            if page.evaluate(HOVER) == "grab":
                again = [gx, gy + dy]
                break
        check("…and pointing at the model again, 'grab'", again is not None and page.evaluate(CURSOR, again) == "grab", f"{again}: {page.evaluate(CURSOR, again) if again else 'the model was not found under the handle'}")
        page.keyboard.press("2")
        page.wait_for_timeout(900)
        left = page.evaluate("() => [...document.querySelectorAll('.canvas *')].filter((e) => e.style && e.style.cursor).map((e) => e.tagName + ':' + e.style.cursor)")
        check("back in 2D, no element is left with a 3D pointer shape", left == [], str(left[:3]))
    ctx.close()
    b.close()
print("all passed" if not fails else f"{len(fails)} FAILED: {fails}")
