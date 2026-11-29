"""Looked through (x-ray) in 3D: pointing at a part says which of its pieces the pointer is on, in a card beside the
pointer (docs/3d.md §11). On a read-only copy of a real project that has a battery or a motor on it:

- as the board is, and looked at for heat, pointing at a part shows no such card;
- looked through, it shows one: a piece inside the part where the pointer is on one, a piece of its outside elsewhere;
- the card goes where the pointer goes, and stays inside the view;
- which piece is pointed at changes nothing in how the board is drawn: nothing comes out of the look it's in (checked
  on a copy with its wires taken off, so no current flows and one picture is the same as the next);
- over a pin's point, the pin's own name shows, and not a piece's card;
- a press where the card is showing still takes the part: the card is nothing a press can land on;
- off the part, and back out of x-ray, the card is gone;
- x-ray switched on with the pointer resting on a part shows nothing until the pointer moves, and then the piece
  that's under it, beside it (never a card left where the pointer once was);
- while the part's menu is open, while the part is dragged and while the view is dragged, there is no card;
- if the project has an ESP32 board: zoomed in on it, pointing at its shield can reaches the chip and the flash
  memory under it;
- no error on the page or its console.

    python tools/probes/xray_3d.py http://127.0.0.1:5197 <project folder>

It reads the project folder and never writes to it.
"""
import io
import json
import sys
from collections import defaultdict

from PIL import Image, ImageChops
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


# A part with pieces inside it that are big enough to point at from where the board opens: a battery, or a motor.
subject = next((p for p in BOARD["parts"] if p["kind"] == "battery"), None) or next((p for p in BOARD["parts"] if p["kind"] == "motor"), None)
if subject is None:
    sys.exit("This project has no battery or motor to look into.")
PID = subject["id"]

TIP = """() => {
  const tip = document.querySelector('.piece-tip');
  if (!tip) return null;
  const r = tip.getBoundingClientRect();
  const room = document.querySelector('.canvas').getBoundingClientRect();
  return { part: tip.dataset.part, piece: tip.dataset.piece, name: tip.querySelector('strong').textContent, words: tip.querySelector('.piece-tip-does').textContent.length,
    at: [Math.round(r.x), Math.round(r.y)], inView: r.left >= room.left - 1 && r.top >= room.top - 1 && r.right <= room.right + 1 && r.bottom <= room.bottom + 1 };
}"""
PAD = "() => document.querySelector('.pad-tip')?.dataset.pad ?? null"
SELECTED = "() => [...document.querySelectorAll('.part.selected')].map((e) => e.dataset.part)"
SPREAD = """() => {
  const c = getComputedStyle(document.querySelector('.piece-tip')).borderTopColor.match(/[0-9.]+/g).map(Number);
  return Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
}"""

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True)
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "404" not in m.text else None)
    open_project(page, URL, BOARD, PROGRAMS, wait_ms=2000)
    box = page.locator(".canvas").first.bounding_box()
    clip = {"x": box["x"], "y": box["y"], "width": box["width"], "height": box["height"]}
    away = (box["x"] + box["width"] - 60, box["y"] + box["height"] - 240)
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.keyboard.press("3")
    page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
    page.wait_for_selector(".view-note", state="detached", timeout=60000)
    page.wait_for_timeout(800)

    def around(pid=PID):
        return page.locator(f'.part[data-part="{pid}"] .part-hit').first.bounding_box()

    def sweep(step=6, pid=PID):
        """The pointer taken over the part and a little round it: where each piece's card shows, and each pin's name."""
        r = around(pid)
        grow = max(r["width"], r["height"]) * 0.6
        pieces, pads, both, out = defaultdict(list), 0, 0, 0
        y = r["y"] - grow
        while y <= r["y"] + r["height"] + grow * 0.3:
            x = r["x"] - grow * 0.5
            while x <= r["x"] + r["width"] + grow * 0.5:
                page.mouse.move(x, y)
                tip, pad = page.evaluate(TIP), page.evaluate(PAD)
                if pad:
                    pads += 1
                if pad and tip:
                    both += 1
                if tip and not tip["inView"]:
                    out += 1
                if tip and tip["part"] == pid:
                    pieces[tip["piece"]].append((x, y))
                x += step
            y += step
        return pieces, pads, both, out

    def middle_of(points):
        cx, cy = sum(x for x, _ in points) / len(points), sum(y for _, y in points) / len(points)
        return min(points, key=lambda p: (p[0] - cx) ** 2 + (p[1] - cy) ** 2)

    def drawn():
        """The board as it's drawn, without the card (which is words over it, not part of it)."""
        page.add_style_tag(content=".piece-tip { visibility: hidden !important; }")
        shot = Image.open(io.BytesIO(page.screenshot(clip=clip))).convert("RGB")
        page.evaluate("() => document.querySelector('head > style:last-of-type').remove()")
        return shot

    # As the board is, and for heat: no card.
    for look, key in (("as the board is", None), ("looked at for heat", "h")):
        if key:
            page.keyboard.press(key)
            page.wait_for_timeout(700)
        pieces, _, _, _ = sweep(12)
        check(f"{look}, pointing at a part shows no card for its pieces", not pieces and page.locator(".piece-tip").count() == 0, json.dumps({k: len(v) for k, v in pieces.items()}))
        if key:
            page.keyboard.press(key)
            page.wait_for_timeout(500)

    # Looked through: a card for the piece under the pointer.
    page.mouse.move(*away)
    page.keyboard.press("x")
    page.wait_for_timeout(900)
    check("looked through, with the pointer off every part there is no card", page.evaluate(TIP) is None)
    pieces, pads, both, out = sweep(6)
    names = {piece: len(at) for piece, at in sorted(pieces.items(), key=lambda e: -len(e[1]))}
    inside_ids = {"battery": {"sixCells", "straps", "anode", "cathode", "collector", "contacts", "conductors"}, "motor": {"magnet", "coil", "commutator", "brushes", "gears", "rotor", "magnets"}}[subject["kind"]]
    found_inside = [piece for piece in pieces if piece in inside_ids]
    found_outside = [piece for piece in pieces if piece not in inside_ids]
    check("looked through, pointing at the part shows a card for a piece inside it", len(found_inside) > 0, json.dumps(names))
    check("…and for a piece of its outside where nothing inside is under the pointer", len(found_outside) > 0, json.dumps(found_outside))
    check("the card is always inside the view", out == 0, f"{out} places where it wasn't")
    check("over a pin's point the pin's name shows, and never a piece's card with it", both == 0, f"{pads} places with a pin's name, {both} with both")

    # It goes where the pointer goes.
    most = max(pieces.items(), key=lambda e: len(e[1]))
    at = middle_of(most[1])
    page.mouse.move(at[0] - 2, at[1])
    page.mouse.move(*at)
    page.wait_for_timeout(200)
    first = page.evaluate(TIP)
    step = next(((x, y) for x, y in most[1] if 4 <= abs(x - at[0]) + abs(y - at[1]) <= 18), None)
    if step and first:
        page.mouse.move(*step)
        page.wait_for_timeout(200)
        second = page.evaluate(TIP)
        check("the card goes where the pointer goes, on the same piece", second is not None and second["piece"] == first["piece"] and second["at"] != first["at"] and abs(second["at"][0] - first["at"][0] - (step[0] - at[0])) <= 2, json.dumps([first, second]))
    else:
        check("the card goes where the pointer goes, on the same piece", False, "no second place on the piece to move to")
    check("its card says what the piece is in words", first is not None and len(first["name"]) > 0 and first["words"] > 20, json.dumps(first))

    # The card has no colour in it, as nothing looked through has.
    spread = page.evaluate(SPREAD)
    check("the card is as colourless as the rest", spread <= 2, f"its border's channels are {spread} apart")

    # A press where the card shows takes the part.
    page.mouse.move(*at)
    page.wait_for_timeout(200)
    page.mouse.click(*at)
    page.wait_for_timeout(500)
    check("a press where the card is showing still selects the part", page.evaluate(SELECTED) == [PID], json.dumps(page.evaluate(SELECTED)))

    # Off the part, and out of x-ray.
    page.mouse.move(*away)
    page.wait_for_timeout(300)
    check("off the part, the card is gone", page.evaluate(TIP) is None)
    page.mouse.move(*at)
    page.wait_for_timeout(300)
    check("back on it, it's back", page.evaluate(TIP) is not None)
    page.keyboard.press("x")
    page.wait_for_timeout(700)
    page.mouse.move(at[0] + 1, at[1])
    page.wait_for_timeout(300)
    check("out of x-ray, there's no card", page.evaluate(TIP) is None)
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)

    # X-ray switched on with the pointer resting on the part: what was under it was found without looking inside
    # anything, so there is no card until the pointer moves, and then it's the piece under it, beside it.
    page.mouse.move(*away)
    page.wait_for_timeout(200)
    page.mouse.move(at[0] - 3, at[1])
    page.mouse.move(*at)
    page.wait_for_timeout(300)
    page.keyboard.press("x")
    page.wait_for_timeout(800)
    check("x-ray switched on with the pointer resting on a part shows no card yet", page.evaluate(TIP) is None, json.dumps(page.evaluate(TIP)))
    page.mouse.move(at[0] + 1, at[1])
    page.wait_for_timeout(300)
    tip = page.evaluate(TIP)
    near = tip is not None and abs(tip["at"][0] - at[0]) < 320 and abs(tip["at"][1] - at[1]) < 160
    check("…and once the pointer moves, the piece under it, beside the pointer", tip is not None and tip["piece"] == first["piece"] and near, json.dumps([tip, at]))

    # A menu open over the board: the pointer is on the menu.
    page.mouse.click(*at, button="right")
    page.wait_for_timeout(400)
    check("while the part's menu is open there is no card", page.locator("[role=menu]").count() == 1 and page.evaluate(TIP) is None)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)

    # The part dragged, then put back; and the view dragged (the right button), then put back.
    saved = page.evaluate("() => localStorage.getItem('bench.files:projects/probe/board.json')")
    page.mouse.move(at[0] - 1, at[1])
    page.mouse.move(*at)
    page.wait_for_timeout(200)
    page.mouse.down()
    seen = 0
    for i in range(1, 11):
        page.mouse.move(at[0] + 6 * i, at[1] - 3 * i)
        page.wait_for_timeout(20)
        seen += 0 if page.evaluate(TIP) is None else 1
    check("while the part is dragged there is no card", seen == 0, f"seen at {seen} of 10 steps")
    page.mouse.up()
    page.wait_for_timeout(400)
    page.keyboard.press("Control+z")
    page.wait_for_timeout(500)
    check("…and undoing the drag puts the board back as it was saved", json.loads(page.evaluate("() => localStorage.getItem('bench.files:projects/probe/board.json')")) == json.loads(saved))
    page.mouse.move(at[0] - 1, at[1])
    page.mouse.move(*at)
    page.wait_for_timeout(200)
    page.mouse.down(button="right")
    seen = 0
    for i in range(1, 11):
        page.mouse.move(at[0] + 8 * i, at[1])
        page.wait_for_timeout(20)
        seen += 0 if page.evaluate(TIP) is None else 1
    check("while the view is dragged there is no card", seen == 0, f"seen at {seen} of 10 steps")
    for i in range(9, -1, -1):
        page.mouse.move(at[0] + 8 * i, at[1])
        page.wait_for_timeout(20)
    page.mouse.up(button="right")
    page.wait_for_timeout(400)
    if page.locator("[role=menu]").count():
        page.keyboard.press("Escape")

    # An ESP32 board, zoomed in on: under its shield can are the chip and its flash memory.
    board = next((p for p in BOARD["parts"] if p["kind"] == "esp32"), None)
    if board:
        r = around(board["id"])
        page.mouse.move(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
        for _ in range(5):
            page.mouse.wheel(0, -240)
            page.wait_for_timeout(120)
        page.wait_for_timeout(700)
        # Coarsely: zoomed in, the board is hundreds of pixels across, and this only asks what can be found.
        r = around(board["id"])
        under, _, _, _ = sweep(max(6, max(r["width"], r["height"]) / 80), board["id"])
        check("pointing at an ESP32 board's shield can reaches the chip and the flash memory under it", "chip" in under and "flash" in under and "can" in under, json.dumps({piece: len(at) for piece, at in under.items()}))
    page.mouse.move(*away)
    page.keyboard.press("x")
    page.wait_for_timeout(500)
    page.keyboard.press("Escape")

    # Which piece is pointed at changes nothing in how the board is drawn. On a copy with its wires taken off and no
    # program: no current flows, nothing turns, so one picture is the same as the next unless pointing changed it.
    open_project(page, URL, {**BOARD, "wires": []}, {}, wait_ms=2000)
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.keyboard.press("3")
    page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
    page.wait_for_selector(".view-note", state="detached", timeout=60000)
    page.keyboard.press("x")
    page.wait_for_timeout(900)
    pieces, _, _, _ = sweep(8)
    if len(pieces) >= 2:
        (one, one_at), (two, two_at) = sorted(pieces.items(), key=lambda e: -len(e[1]))[:2]
        page.mouse.move(*middle_of(one_at))
        page.wait_for_timeout(400)
        a, again = drawn(), drawn()
        page.mouse.move(*middle_of(two_at))
        page.wait_for_timeout(400)
        other = drawn()
        still = max(high for _, high in ImageChops.difference(a, again).getextrema())
        most_off = max(high for _, high in ImageChops.difference(a, other).getextrema())
        check("which piece is pointed at changes nothing in how the board is drawn", still <= 3 and most_off <= 3, f"{one} then {two}: off by up to {most_off} of 255 (two pictures of the same: {still})")
        data = list(other.get_flattened_data()) if hasattr(other, "get_flattened_data") else list(other.getdata())
        coloured = sum(1 for r, g, b2 in data if max(r, g, b2) - min(r, g, b2) > 60) / len(data)
        check("…and there is no colour in it", coloured < 0.001, f"{coloured:.4f} of the picture coloured")
    else:
        check("which piece is pointed at changes nothing in how the board is drawn", False, "fewer than two pieces found to point at")

    check("no errors on the page or its console", not errors, "; ".join(errors[:3]))
    b.close()

print("all passed" if not fails else f"{len(fails)} FAILED: " + "; ".join(fails))
sys.exit(1 if fails else 0)
