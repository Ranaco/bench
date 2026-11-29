"""The board in 3D, on a copy of a real board, done for real in a browser (Edge, headless):

- three.js isn't fetched before 3D is first chosen;
- the 3D parts draw, and a click on a model selects its part;
- the camera turns and leans with a drag of empty board, and the models follow the tilted board;
- switching ten times leaves the saved board as it was, and Undo still has nothing to undo;
- in 3D, a wire can be made from one model's pin to another's (dragged, or with two clicks), and to and from a pin of a
  part with no model; Esc and a drop on empty table make none;
- in 3D, a model can be dragged to move its part (and the model goes with it), its ring turns it (a click a quarter,
  a drag round as far as it goes), the handle above it raises it (and PgDn lowers it), a knob turns by its shaft, a
  right-click on a model opens its part's menu, and undoing all of it brings the board back as it was;
- nothing on the page errors;
- where the browser draws the tilted board too slowly (Firefox), it goes back to 2D with a reason.

    python tools/probes/board_3d.py http://127.0.0.1:5197 <project folder> [--shots <folder>] [firefox]

It reads the project folder (board.json, programs/) and never writes to it: the board goes into the browser's own
storage. With --shots, it saves a screenshot at each step, to look at: text alone can't show 3D.
"""
import json
import re
import pathlib
import sys

from playwright.sync_api import sync_playwright

from common import inspector_text, open_project, read_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL = sys.argv[1]
BOARD, PROGRAMS = read_project(sys.argv[2])
# A ground symbol beside the board's parts, in the probe's own copy: the one kind of part that never gets a model, so
# its pin is always on the table, whatever else has one by now.
FLAT = "probe_ground"
BOARD["parts"].append({
    "id": FLAT, "kind": "ground", "label": "GND9",
    "x": round((min(p["x"] for p in BOARD["parts"]) - 120) / 20) * 20,
    "y": round(sum(p["y"] for p in BOARD["parts"]) / len(BOARD["parts"]) / 20) * 20,
    "rotation": 0, "props": {},
})
SHOTS = pathlib.Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None
FIREFOX = "firefox" in sys.argv[3:]
if SHOTS:
    SHOTS.mkdir(parents=True, exist_ok=True)

SAVED = "() => localStorage.getItem('bench.files:projects/probe/board.json')"
HOVER = "() => document.querySelector('.canvas')?.dataset.hover ?? null"
# Where each part is on screen: the middle of its pins (where its model stands over the table).
HITS = """() => {
  // The middle of each part's box on the board: where its model stands (its symbol's box is there even when hidden).
  return [...document.querySelectorAll('.part[data-part]')].map((el) => {
    const r = el.querySelector('.part-hit').getBoundingClientRect();
    return { id: el.getAttribute('data-part'), x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
}"""
STATE = """() => ({
  space: document.querySelector('.view-switch [aria-checked="true"]')?.textContent ?? null,
  tilted: !!document.querySelector('.board.tilted'),
  layer: !!document.querySelector('canvas.board-3d'),
  frames: Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0),
  undo: !document.querySelector('button[title="Undo (Ctrl+Z)"]')?.disabled,
  note: document.querySelector('.view-note')?.textContent ?? null,
  selected: [...document.querySelectorAll('.part.selected')].map((el) => el.getAttribute('data-part')).sort(),
  wiresSelected: document.querySelectorAll('.wire-line.selected').length,
  wires3d: Number(document.querySelector('canvas.board-3d')?.dataset.wires ?? 0),
  flatWires: [...document.querySelectorAll('.wire-line')].filter((el) => getComputedStyle(el).display !== 'none').length,
})"""
failures = []


def reading(text):
    """A reading as a number and the words after it: "13,072 rpm" is (13072.0, "rpm"). None if it isn't a number."""
    match = re.match(r"^\s*([-\u2212+]?[0-9][0-9,]*(?:\.[0-9]+)?)\s*(.*)$", text)
    return (float(match.group(1).replace(",", "").replace("\u2212", "-")), match.group(2)) if match else None


def says(row, rows):
    """Whether the Inspector's rows say what a callout's row says. The callout reads four times a second and the
    Inspector as the circuit runs, so a reading that's moving (a motor's speed) may be a moment older in one: the same
    words, and a number within a hundredth of the other's, is the same reading."""
    if row in rows:
        return True
    mine = reading(row[1])
    for name, value in rows:
        theirs = reading(value)
        if name == row[0] and mine and theirs and mine[1] == theirs[1] and abs(mine[0] - theirs[0]) <= 0.01 * max(abs(mine[0]), abs(theirs[0])):
            return True
    return False


def check(what, ok, detail=""):
    print(("ok    " if ok else "FAIL  ") + what + (f"  ({detail})" if detail else ""))
    if not ok:
        failures.append(what)


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(SHOTS / f"{name}.png"))


# A selected part's callout: its rows, where its panel and the end of its leader are, whether it's inside the board's
# view, and whether what's under the middle of the panel is the board (the callout takes no presses).
CALLOUT = """() => {
  const panel = document.querySelector('.callout-panel');
  const ring = document.querySelector('.callout-leader circle');
  const view = document.querySelector('.canvas')?.getBoundingClientRect();
  if (!panel || !ring || !view) return null;
  const r = panel.getBoundingClientRect();
  const under = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return {
    rows: [...panel.querySelectorAll('dl div')].map((d) => [d.querySelector('dt')?.textContent ?? '', d.querySelector('dd')?.textContent ?? '']),
    panel: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
    ring: [Math.round(Number(ring.getAttribute('cx'))), Math.round(Number(ring.getAttribute('cy')))],
    inside: r.x >= view.x && r.y >= view.y && r.right <= view.right && r.bottom <= view.bottom,
    through: under !== null && !under.closest('.callout'),
  };
}"""

with sync_playwright() as pw:
    browser = pw.firefox.launch(headless=True) if FIREFOX else pw.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors, fetched = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    # A failed load is reported by its response, below; /__bench/ is the dev server's alone, so a build served
    # without it always gets a 404 there.
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and not m.text.startswith("Failed to load resource") else None)
    page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 and "/__bench/" not in r.url else None)
    page.on("request", lambda r: fetched.append(r.url))

    open_project(page, URL, BOARD, PROGRAMS)
    before = page.evaluate(SAVED)
    check("three.js not fetched before 3D is chosen", not any("/three-" in u or "Board3d" in u for u in fetched))
    shot(page, "1-2d")

    # Into 3D, with the key.
    page.keyboard.press("3")
    page.wait_for_timeout(1800)
    if FIREFOX:
        # A browser that draws the tilted board slowly is given up to three looks before it's sent back to 2D (the
        # first is also when the 3D parts load): a few seconds in all.
        try:
            page.wait_for_function("() => document.querySelector('.view-note')?.textContent?.includes('stays 2D')", timeout=8000)
        except Exception:
            pass
    s = page.evaluate(STATE)
    print("      3D:", json.dumps(s))
    if not s["tilted"]:
        # Too slow here (or no WebGL): the board goes back to 2D with a reason, and 3D is switched off.
        print("      note:", s["note"])
        disabled = page.evaluate("() => document.querySelector('.view-switch button[aria-checked=\"false\"]')?.disabled ?? false")
        check("this browser can't do 3D well: back to 2D, with the reason, and 3D switched off", "stays 2D" in (s["note"] or "") and not s["layer"] and disabled, json.dumps(s))
        shot(page, "2-fallback")
        page.keyboard.press("3")
        page.wait_for_timeout(600)
        check("…and 3 does nothing more", not page.evaluate(STATE)["tilted"])
        check("the saved board is as it was", page.evaluate(SAVED) == before)
        check("no page errors", not errors, "; ".join(errors[:3]))
        browser.close()
        print("all passed" if not failures else f"{len(failures)} failed")
        sys.exit(1 if failures else 0)
    check("3 tilts the board and draws the 3D parts", s["tilted"] and s["layer"] and s["frames"] > 0, f"frames {s['frames']}")
    check("…and says, once, what can be done there", "Drag a part to move it" in (s["note"] or ""), s["note"] or "")
    check("three.js fetched once 3D is chosen", any("/three-" in u for u in fetched))
    shot(page, "2-3d")

    # The 2D drawing makes way for the models: a part with a model shows only its label and its wired pins; T traces
    # the drawing faintly under them, and T again takes it away. Parts without a model keep their symbols.
    DRAWN = """() => ({
      modelled: document.querySelectorAll('.part.modelled').length,
      traced: document.querySelectorAll('.part.traced').length,
      plain: document.querySelectorAll('.part:not(.modelled):not(.traced)').length,
      unshown: document.querySelectorAll('.pin-group.unshown').length,
      pressed: document.querySelector('.view-trace[aria-keyshortcuts="T"]')?.getAttribute('aria-pressed') ?? null,
    })"""
    d = page.evaluate(DRAWN)
    check("in 3D, parts with a model hide their symbols and unwired pins; the rest keep theirs", d["modelled"] > 0 and d["traced"] == 0 and d["unshown"] > 0 and d["pressed"] == "false", json.dumps(d))
    page.keyboard.press("t")
    page.wait_for_timeout(400)
    t = page.evaluate(DRAWN)
    check("T traces the 2D drawing faintly under the models", t["traced"] == d["modelled"] and t["modelled"] == 0 and t["unshown"] == 0 and t["pressed"] == "true", json.dumps(t))
    shot(page, "2b-traced")
    page.keyboard.press("t")
    page.wait_for_timeout(400)
    check("…and T again takes it away, the board unchanged", page.evaluate(DRAWN) == d and page.evaluate(SAVED) == before)

    # Wires in 3D: a jumper for every wire on the board, the flat ones gone from the table.
    s3 = page.evaluate(STATE)
    check("every wire is a 3D wire, from pin to pin, and the flat ones are gone", s3["wires3d"] == len(BOARD["wires"]) and s3["flatWires"] == 0, f"{s3['wires3d']} 3D of {len(BOARD['wires'])}, {s3['flatWires']} flat showing")

    # Click each part's middle (the middle of its pins, where its model stands over the table): it gets selected.
    canvas = page.locator(".canvas").first.bounding_box()
    hits = page.evaluate(HITS)
    picked = 0
    for hit in hits:
        page.mouse.click(hit["x"], hit["y"])
        page.wait_for_timeout(120)
        sel = page.evaluate(STATE)["selected"]
        if sel == [hit["id"]]:
            picked += 1
        else:
            print(f"      clicked the middle of {hit['id']}'s pins, selected {sel}")
    check("a click on each part's middle selects that part", picked == len(hits), f"{picked} of {len(hits)}")
    if hits:
        page.mouse.click(hits[0]["x"], hits[0]["y"])
        page.wait_for_timeout(200)
        print("      inspector:", inspector_text(page)[:120])
    shot(page, "3-selected")

    # A drag of empty board turns the view round; the models redraw with it.
    frames = page.evaluate(STATE)["frames"]
    x0, y0 = canvas["x"] + canvas["width"] * 0.85, canvas["y"] + canvas["height"] * 0.85
    page.mouse.move(x0, y0)
    page.mouse.down()
    for i in range(1, 11):
        page.mouse.move(x0 - 30 * i, y0 - 6 * i)
        page.wait_for_timeout(16)
    page.mouse.up()
    page.wait_for_timeout(300)
    after = page.evaluate(STATE)
    check("dragging empty board turns the view, and the models redraw", after["frames"] > frames and after["tilted"], f"{frames} → {after['frames']} frames")
    shot(page, "4-turned")

    # Back to 2D, then ten switches: the board is as it was, and nothing to undo.
    page.keyboard.press("2")
    page.wait_for_timeout(1200)
    s = page.evaluate(STATE)
    check("2 lays the board flat again, the 3D parts gone", not s["tilted"] and not s["layer"], json.dumps(s))
    shot(page, "5-back-to-2d")
    for i in range(10):
        page.keyboard.press("3" if i % 2 == 0 else "2")
        page.wait_for_timeout(900)
    page.wait_for_timeout(600)
    s = page.evaluate(STATE)
    check("ten switches leave the saved board as it was", page.evaluate(SAVED) == before)
    check("…and Undo with nothing to undo", not s["undo"])

    # Working the board in 3D.
    page.keyboard.press("3")
    page.wait_for_timeout(1500)

    def part_now(pid):
        return next(p for p in json.loads(page.evaluate(SAVED))["parts"] if p["id"] == pid)

    def middle(pid):
        return next(h for h in page.evaluate(HITS) if h["id"] == pid)

    def hover_at(x, y):
        # The pointer's hint updates a moment after it moves (React draws it on the next frame).
        page.mouse.move(x, y)
        page.wait_for_timeout(20)
        return page.evaluate(HOVER)

    # A motor's model, taken hold of and dragged: its part moves, and its model with it.
    motor = next((h["id"] for h in hits if part_now(h["id"])["kind"] == "motor"), None)
    if motor:
        start = middle(motor)
        check("pointing at a model shows it can be taken hold of", hover_at(start["x"], start["y"]) == "grab", str(page.evaluate(HOVER)))
        was = part_now(motor)
        page.mouse.down()
        for i in range(1, 13):
            page.mouse.move(start["x"] + 10 * i, start["y"] + 4 * i)
            page.wait_for_timeout(16)
        page.wait_for_timeout(120)
        held = page.evaluate("() => document.querySelector('.board')?.classList.contains('moving')")
        shot(page, "6-dragging")
        page.mouse.up()
        page.wait_for_timeout(400)
        now = part_now(motor)
        check("dragging a model moves its part", (now["x"], now["y"]) != (was["x"], was["y"]) and held, f"({was['x']}, {was['y']}) → ({now['x']}, {now['y']})")
        moved_to = middle(motor)
        page.mouse.click(moved_to["x"], moved_to["y"])
        page.wait_for_timeout(150)
        check("…and its model went with it: a click on it there selects it", page.evaluate(STATE)["selected"] == [motor] and hover_at(moved_to["x"], moved_to["y"]) == "grab")

        # Its ring: a click turns it a quarter; dragging round turns it as far as the pointer goes.
        grip = page.locator(".turn-grip").bounding_box()
        check("the selected part has a ring to turn it by", grip is not None)
        if grip:
            shot(page, "7-ring")
            was = part_now(motor)["rotation"]
            page.mouse.click(grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2)
            page.wait_for_timeout(400)
            check("a click on the ring turns it a quarter", part_now(motor)["rotation"] == (was + 90) % 360, f"{was} → {part_now(motor)['rotation']}")
            track = page.locator(".turn-track").bounding_box()
            grip = page.locator(".turn-grip").bounding_box()
            cx, cy = track["x"] + track["width"] / 2, track["y"] + track["height"] / 2
            gx, gy = grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2
            rx, ry = track["width"] / 2, track["height"] / 2
            import math
            a0 = math.atan2((gy - cy) / ry, (gx - cx) / rx)
            was = part_now(motor)["rotation"]
            page.mouse.move(gx, gy)
            page.mouse.down()
            for i in range(1, 19):
                a = a0 + math.pi * i / 18
                page.mouse.move(cx + rx * math.cos(a), cy + ry * math.sin(a))
                page.wait_for_timeout(16)
            page.wait_for_timeout(150)
            shot(page, "8-turning")
            label = page.evaluate("() => document.querySelector('.turn-label')?.textContent ?? null")
            page.mouse.up()
            page.wait_for_timeout(400)
            check("dragging the ring half way round turns it half a turn", part_now(motor)["rotation"] == (was + 180) % 360, f"{was} → {part_now(motor)['rotation']}, label {label}")

    # A knob's shaft: found by pointing round its model until the pointer says it works it; dragged up, it turns.
    knob = next((h["id"] for h in hits if part_now(h["id"])["kind"] == "knob"), None)
    if knob:
        at = middle(knob)
        found = None
        for dy in range(-70, 31, 5):
            for dx in range(-40, 41, 5):
                if hover_at(at["x"] + dx, at["y"] + dy) == "work":
                    found = (at["x"] + dx, at["y"] + dy)
                    break
            if found:
                break
        check("pointing at a knob's shaft shows it works it", found is not None)
        if found:
            was = part_now(knob)["props"].get("turn", 0.5)
            page.mouse.move(*found)
            page.mouse.down()
            for i in range(1, 9):
                page.mouse.move(found[0] + 5 * i, found[1] - 5 * i)
                page.wait_for_timeout(16)
            page.mouse.up()
            page.wait_for_timeout(400)
            now = part_now(knob)
            check("dragging a knob's shaft turns the knob, and leaves it where it was", now["props"].get("turn", 0.5) != was and now["x"] == part_now(knob)["x"], f"turn {was} → {now['props'].get('turn')}")

    # Raising a part: the handle above its selected model, dragged up; PgDn lowers it a step.
    if motor:
        at = middle(motor)
        page.mouse.click(at["x"], at["y"])
        page.wait_for_timeout(200)
        handle = None
        for dy in range(10, -161, -6):
            for dx in range(-36, 37, 6):
                if hover_at(at["x"] + dx, at["y"] + dy) == "lift":
                    handle = (at["x"] + dx, at["y"] + dy)
                    break
            if handle:
                break
        check("a selected model has a handle above it to raise it", handle is not None, f"selected {page.evaluate(STATE)['selected']}, handle at {handle}")
        # Its callout: beside it, saying what the Inspector says, and only to look at (a press goes through it).
        page.wait_for_timeout(600)
        callout = page.evaluate(CALLOUT)
        said = page.evaluate("() => [...document.querySelectorAll('.inspector .readings div')].map((d) => [d.querySelector('dt')?.textContent ?? '', d.querySelector('dd')?.textContent ?? ''])")
        check(
            "a selected model has a callout beside it, saying what the Inspector says",
            callout is not None and len(callout["rows"]) > 0 and all(says(row, said) for row in callout["rows"]),
            json.dumps({"callout": callout["rows"] if callout else None, "inspector": said}),
        )
        if callout:
            check("…inside the view, and a press on it goes through to the board", callout["inside"] and callout["through"], json.dumps({k: callout[k] for k in ("inside", "through", "panel")}))
            page.mouse.move(canvas["x"] + canvas["width"] / 2, canvas["y"] + canvas["height"] / 2)
            page.mouse.wheel(0, -240)
            page.wait_for_timeout(500)
            closer = page.evaluate(CALLOUT)
            check("…and it follows the part as the view moves", closer is not None and closer["ring"] != callout["ring"], json.dumps([callout["ring"], closer["ring"] if closer else None]))
            page.mouse.wheel(0, 240)
            page.wait_for_timeout(500)
            # The view dragged along (the right button) until the part is out of it: its callout goes with it, and comes
            # back when the view is dragged back to exactly where it was.
            # From near one side of the view to near the other, away from the part: both ends of the drag are on the board.
            grab = (0, canvas["y"] + canvas["height"] - 110)
            sides = (canvas["x"] + canvas["width"] * 0.88, canvas["x"] + canvas["width"] * 0.12)
            out_from, out_to = sides if callout["ring"][0] < canvas["width"] / 2 else sides[::-1]

            def pan(from_x, to_x):
                page.mouse.move(from_x, grab[1])
                page.mouse.down(button="right")
                for i in range(1, 21):
                    page.mouse.move(from_x + (to_x - from_x) * i / 20, grab[1])
                    page.wait_for_timeout(16)
                page.mouse.up(button="right")
                page.wait_for_timeout(400)

            pan(out_from, out_to)
            gone = page.evaluate(CALLOUT)
            check("…and goes when the part is out of the view, not to the view's edge", gone is None, json.dumps(gone["ring"] if gone else None))
            pan(out_to, out_from)
            back = page.evaluate(CALLOUT)
            check("…and comes back with it, where it was", back is not None and abs(back["ring"][0] - callout["ring"][0]) <= 2 and abs(back["ring"][1] - callout["ring"][1]) <= 2, json.dumps([callout["ring"], back["ring"] if back else None]))
        if handle:
            page.mouse.move(*handle)
            page.mouse.down()
            for i in range(1, 11):
                page.mouse.move(handle[0], handle[1] - 8 * i)
                page.wait_for_timeout(16)
            page.wait_for_timeout(200)
            label = page.evaluate("() => document.querySelector('.raise-label')?.textContent ?? null")
            shot(page, "9-raising")
            page.mouse.up()
            page.wait_for_timeout(400)
            up = part_now(motor).get("raised", 0)
            check("dragging the handle up raises the part, showing how high", up > 0 and label is not None and "mm above the table" in label, f"{up} mm, label {label}")
            inspector = inspector_text(page)
            check("…and the Inspector says so", f"Raised {up} mm" in inspector, inspector[:160])
            lifted = page.evaluate(CALLOUT)
            rested = callout["ring"][1] if callout else None
            check("…and its callout points at it up there", lifted is not None and rested is not None and lifted["ring"][1] < rested - 4, json.dumps([rested, lifted["ring"] if lifted else None]))
            page.keyboard.press("PageDown")
            page.wait_for_timeout(400)
            check("PgDn lowers it a step", part_now(motor).get("raised", 0) == max(up - 5, 0), f"{up} → {part_now(motor).get('raised', 0)}")

    # A wire in 3D, found by pointing along the square routes it could take between its ends until the pointer says it
    # can be clicked: a click selects it, and shows its bend handles. Dragging the middle of a run bends it there (saved
    # with the board); right-click, Tidy route, and it's back on its clean route.
    def wire_now(wid):
        return next(w for w in json.loads(page.evaluate(SAVED))["wires"] if w["id"] == wid)

    picked_wire = None
    for wire in BOARD["wires"][:16]:
        ends = page.evaluate("""([a, b]) => [a, b].map((key) => {
          const r = document.querySelector(`.pin-group[data-pin="${key}"] .pin`)?.getBoundingClientRect();
          return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
        })""", [f"{wire['a']['part']}.{wire['a']['pin']}", f"{wire['b']['part']}.{wire['b']['pin']}"])
        if None in ends:
            continue
        (ax, ay), (bx, by) = (ends[0]["x"], ends[0]["y"]), (ends[1]["x"], ends[1]["y"])
        paths = [[(ax, ay), (bx, by)], [(ax, ay), (bx, ay), (bx, by)], [(ax, ay), (ax, by), (bx, by)]]
        for path in paths:
            for (x0, y0), (x1, y1) in zip(path, path[1:]):
                for k in range(1, 15):
                    x, y = x0 + (x1 - x0) * k / 15, y0 + (y1 - y0) * k / 15
                    if hover_at(x, y) == "wire":
                        page.mouse.click(x, y)
                        page.wait_for_timeout(200)
                        if page.evaluate(STATE)["wiresSelected"] == 1:
                            picked_wire = page.evaluate("() => [...document.querySelectorAll('.bend-handles circle')].map((c) => c.getAttribute('data-bend'))[0]?.split('|')[0] ?? null")
                        break
                if picked_wire:
                    break
            if picked_wire:
                break
        if picked_wire:
            break
    check("clicking a wire in 3D selects it, and shows its bend handles", picked_wire is not None, str(picked_wire))
    if picked_wire:
        shot(page, "9b-wire-selected")
        mid = page.locator(f'.bend-mid[data-bend^="{picked_wire}|"]').first.bounding_box()
        if mid:
            mx, my = mid["x"] + mid["width"] / 2, mid["y"] + mid["height"] / 2
            page.mouse.move(mx, my)
            page.mouse.down()
            for i in range(1, 9):
                page.mouse.move(mx + 6 * i, my + 5 * i)
                page.wait_for_timeout(16)
            page.mouse.up()
            page.wait_for_timeout(500)
            bent = wire_now(picked_wire).get("bends3d")
            check("dragging the middle of a run bends the wire there (in 3D only: its 2D drawing keeps its own route), and the bend is saved", bool(bent) and "bends" not in wire_now(picked_wire) and page.evaluate(STATE)["wires3d"] == len(BOARD["wires"]), json.dumps(bent))
            shot(page, "9c-wire-bent")
            corner = page.locator(f'.bend-corner[data-bend^="{picked_wire}|"]').first.bounding_box()
            if corner and len(bent or []) > 1:
                # A double press on a bend takes that bend out, and leaves the others.
                cx, cy = corner["x"] + corner["width"] / 2, corner["y"] + corner["height"] / 2
                page.mouse.click(cx, cy)
                page.wait_for_timeout(120)
                page.mouse.click(cx, cy)
                page.wait_for_timeout(500)
                fewer = wire_now(picked_wire).get("bends3d") or []
                check("a double press on a bend takes that bend out", len(fewer) == len(bent) - 1, f"{len(bent)} bends, then {len(fewer)}")
                corner = page.locator(f'.bend-corner[data-bend^="{picked_wire}|"]').first.bounding_box()
            if corner:
                page.mouse.click(corner["x"] + corner["width"] / 2, corner["y"] + corner["height"] / 2, button="right")
                page.wait_for_timeout(250)
                tidy = page.locator('[role=menu] [role=menuitem]', has_text="Tidy route")
                check("right-clicking a bent wire offers to tidy its route", tidy.count() == 1, ", ".join(page.locator('[role=menu] [role=menuitem]').all_inner_texts()) if tidy.count() != 1 else "")
                if tidy.count() == 1:
                    tidy.click()
                    page.wait_for_timeout(500)
                    check("…and Tidy route puts it back on its clean route", "bends3d" not in wire_now(picked_wire))
                else:
                    page.keyboard.press("Escape")

    # Wiring in 3D. Each pin of a model has a point where wires join it; its name shows beside the pointer. They're
    # found here by pointing all over a model until each name has been read.
    PAD = "() => document.querySelector('.pad-tip')?.dataset.pad ?? null"
    page.keyboard.press("Escape")

    def pads_round(pid, reach, step):
        at = middle(pid)
        found = {}
        for dy in range(-reach, reach + 1, step):
            for dx in range(-reach, reach + 1, step):
                page.mouse.move(at["x"] + dx, at["y"] + dy)
                page.wait_for_timeout(12)
                pad = page.evaluate(PAD)
                if pad and pad.startswith(pid + ".") and pad not in found:
                    found[pad] = (at["x"] + dx, at["y"] + dy)
        return found

    def wires_now():
        return json.loads(page.evaluate(SAVED))["wires"]

    def joins(wire, a, b):
        ends = {f"{wire['a']['part']}.{wire['a']['pin']}", f"{wire['b']['part']}.{wire['b']['pin']}"}
        return ends == {a, b}

    chip = next((h["id"] for h in hits if part_now(h["id"])["kind"] == "esp32"), None)
    driver = next((h["id"] for h in hits if part_now(h["id"])["kind"] == "driver"), None)
    pack = FLAT if any(h["id"] == FLAT for h in hits) else None
    if chip and driver:
        chip_pads = pads_round(chip, 120, 3)
        driver_pads = pads_round(driver, 36, 2)
        missing = sorted(p["id"] for p in CHIP_PINS if f"{chip}.{p['id']}" not in chip_pads) if (CHIP_PINS := page.evaluate("(id) => [...document.querySelectorAll(`.pin-group[data-pin^='${id}.']`)].map((el) => ({ id: el.getAttribute('data-pin').split('.')[1] }))", chip)) else []
        check("every pin of a model can be pointed at by name, at the default zoom", len(chip_pads) == 38 and len(driver_pads) == 16, f"ESP32 {len(chip_pads)} of 38 (missing {missing}), driver {len(driver_pads)} of 16")
        a, b = f"{chip}.gpio25", f"{driver}.gnd3"
        if a in chip_pads and b in driver_pads:
            count = len(wires_now())
            # Dragged from one pin's point to another's.
            page.mouse.move(*chip_pads[a])
            page.mouse.down()
            page.mouse.move(chip_pads[a][0] + 20, chip_pads[a][1] - 20)
            page.wait_for_timeout(60)
            page.mouse.move(*driver_pads[b])
            page.wait_for_timeout(120)
            label = page.evaluate(PAD)
            shot(page, "9d-wiring")
            page.mouse.up()
            page.wait_for_timeout(500)
            made = wires_now()
            check("dragging from one pin's point to another's wires exactly those two pins", len(made) == count + 1 and joins(made[-1], a, b) and label == b, f"{len(made) - count} new, label {label}")
            check("…and it's drawn as a 3D wire like the rest", page.evaluate(STATE)["wires3d"] == len(made))

            # Click, then click: the same, without holding the button.
            c, d = f"{chip}.gpio26", f"{driver}.gnd2"
            if c in chip_pads and d in driver_pads:
                page.mouse.click(*chip_pads[c])
                page.wait_for_timeout(150)
                page.mouse.move(*driver_pads[d])
                page.wait_for_timeout(120)
                page.mouse.click(*driver_pads[d])
                page.wait_for_timeout(500)
                check("a click on one pin's point, then on another's, wires them too", len(wires_now()) == count + 2 and joins(wires_now()[-1], c, d))

            # Esc drops a wire being drawn; a drop on empty table adds none; and neither moves the part.
            where = part_now(chip)
            undo_before = page.evaluate(STATE)["undo"]
            total = len(wires_now())
            page.mouse.click(*chip_pads[f"{chip}.gpio27"])
            page.wait_for_timeout(150)
            page.mouse.move(chip_pads[f"{chip}.gpio27"][0] - 80, chip_pads[f"{chip}.gpio27"][1])
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)
            page.mouse.move(*chip_pads[f"{chip}.gpio27"])
            page.mouse.down()
            page.mouse.move(40, canvas["y"] + canvas["height"] - 140)
            page.wait_for_timeout(80)
            page.mouse.up()
            page.wait_for_timeout(500)
            still = part_now(chip)
            check("Esc drops a wire being drawn, a drop on empty table adds none, and the part stays where it was", len(wires_now()) == total and (still["x"], still["y"]) == (where["x"], where["y"]) and page.evaluate(STATE)["undo"] == undo_before)

        # To and from a part with no model: its pins are still on the table.
        if pack:
            spots = page.evaluate("""(id) => Object.fromEntries(['pin'].map((pin) => {
              const r = document.querySelector(`.pin-group[data-pin="${id}.${pin}"] .pin`).getBoundingClientRect();
              return [pin, [r.x + r.width / 2, r.y + r.height / 2]];
            }))""", pack)
            total = len(wires_now())
            e = f"{chip}.gpio14"
            if e in chip_pads:
                page.mouse.move(*chip_pads[e])
                page.mouse.down()
                page.mouse.move(chip_pads[e][0] - 15, chip_pads[e][1] + 15)
                page.mouse.move(*spots["pin"])
                page.wait_for_timeout(120)
                page.mouse.up()
                page.wait_for_timeout(500)
                check("a model's pin wires to a pin on the table of a part with no model", len(wires_now()) == total + 1 and joins(wires_now()[-1], e, f"{pack}.pin"))
            # From the ground's pin, where a wire already ends: the pin comes before the wire lying on it.
            f = f"{chip}.gpio33"
            if f in chip_pads:
                page.mouse.move(*spots["pin"])
                page.mouse.down()
                page.mouse.move(spots["pin"][0] + 15, spots["pin"][1] - 15)
                page.mouse.move(*chip_pads[f])
                page.wait_for_timeout(120)
                page.mouse.up()
                page.wait_for_timeout(500)
                check("…and the other way, from the table to a model's pin", joins(wires_now()[-1], f, f"{pack}.pin"), json.dumps(wires_now()[-1]))
        shot(page, "9e-wired")

    # The light: L opens its dial; dragging the sun moves it, and the shadows with it.
    page.keyboard.press("Escape")
    page.keyboard.press("l")
    page.wait_for_timeout(300)
    sky = page.locator(".light-sky").bounding_box()
    check("L opens the light dial", sky is not None)
    if sky:
        light_before = page.evaluate("() => localStorage.getItem('bench.view.light')")
        frames = page.evaluate(STATE)["frames"]
        shot(page, "10a-light")
        cx, cy = sky["x"] + sky["width"] / 2, sky["y"] + sky["height"] / 2
        page.mouse.move(cx, cy - 20)
        page.mouse.down()
        for i in range(1, 11):
            page.mouse.move(cx - 4 * i, cy - 20 + 3 * i)
            page.wait_for_timeout(16)
        page.mouse.up()
        page.wait_for_timeout(300)
        light_after = page.evaluate("() => localStorage.getItem('bench.view.light')")
        check("dragging the sun moves the light, and the board redraws", light_after != light_before and page.evaluate(STATE)["frames"] > frames, str(light_after))
        shot(page, "10b-light-moved")
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        check("Esc closes the dial", page.locator(".light-sky").count() == 0)

    # A right-click on a model (one on the table: the motor's raised by now): its part's menu.
    chip = next((h["id"] for h in hits if part_now(h["id"])["kind"] == "esp32"), None)
    if chip:
        at = middle(chip)
        page.mouse.click(at["x"], at["y"], button="right")
        page.wait_for_timeout(250)
        menu = page.evaluate("() => [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((el) => el.textContent.trim())")
        check("right-clicking a model opens its part's menu", any(m.startswith("Rotate") for m in menu), ", ".join(menu[:6]))
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)

    # Undo it all: the board as it was.
    for _ in range(40):
        if not page.evaluate(STATE)["undo"]:
            break
        page.keyboard.press("Control+z")
        page.wait_for_timeout(150)
    page.wait_for_timeout(1000)  # a project is saved a moment after it last changed
    after = page.evaluate(SAVED)
    if json.loads(after) != json.loads(before):
        a, b = json.loads(before), json.loads(after)
        changed = [p["id"] for p in b["parts"] if p not in a["parts"]]
        print("      still different after undoing:", changed, "undo:", page.evaluate(STATE)["undo"])
    check("undoing it all brings the board back as it was", json.loads(after) == json.loads(before))
    check("no page errors", not errors, "; ".join(errors[:3]))
    browser.close()

print("all passed" if not failures else f"{len(failures)} failed")
sys.exit(1 if failures else 0)
