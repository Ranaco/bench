"""Focus (docs/3d.md §12): a part looked at where it stands on the board. The view goes down to it, the rest of the
board goes a little out of focus and the whole board runs in slow motion; nothing is lifted out into a view of its
own. On a read-only copy of a real project, with motion on (as most people have it):

From the 2D board:
- the part's menu focuses on it, and three.js isn't fetched for that;
- the view goes in on the part, the board stays 2D, and its currents' dots run at about a tenth of their speed;
- Take it apart is offered in 2D too, and three.js still isn't fetched until it's pressed;
- another part pressed isn't picked, a right-click opens no menu, and Delete, R and undo do nothing;
- Esc lets go of it: the view is back where it was, the dots are back to speed, nothing was saved and there's
  nothing to undo; the Back button and F do the same, and F and a double press focus;
- F waits while a wire is half drawn.

In 3D:
- the view goes down to the part's model, which stays where it stands, and a place round it is kept sharp;
- its callout is still beside it;
- Take it apart takes the model apart on the table, and the view is fitted to all of it; its pieces are listed, one
  picked from the list shows its card, and so does a press on a piece of the model;
- the look can still be changed (X for x-ray) and the part stays in focus;
- a knob in focus still turns by its shaft;
- going to 2D lets go of it, and so does going to 3D from a focus in 2D (by 3, or by X, which goes to 3D for its
  x-ray): each gets where it's going, from the view as it was before the focus;
- Take it apart from a focus in 2D goes to 3D with the part in focus there and taken apart; three times there and
  back, the views it comes back to are the same each time;
- once it's let go of, the view goes no closer than the board's own limit again;
- another window brought in front of the board lets go of it;
- no error on the page or its console.

    python tools/probes/focus_3d.py http://127.0.0.1:5197 <project folder>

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


# The board as saved: what it says, not how it's written down (the page writes its keys in its own order).
SAVED = "() => JSON.parse(localStorage.getItem('bench.files:projects/probe/board.json'))"
MIDDLE = """(id) => { const r = document.querySelector(`.part[data-part="${id}"] .part-hit`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }"""
STATE = """() => ({
  focus: document.querySelector('.focus-bar strong')?.textContent ?? null,
  buttons: [...document.querySelectorAll('.focus-bar button')].map((b) => b.textContent.trim()),
  blur: document.querySelectorAll('.focus-blur:not(.leaving)').length,
  stage: document.querySelectorAll('.pane-board .viewer-stage').length,
  pieces: [...document.querySelectorAll('.focus-pieces .viewer-pieces button')].map((b) => b.textContent.trim()),
  card: document.querySelector('.focus-pieces .viewer-card h3')?.textContent ?? null,
  zoom: Number(([...document.querySelectorAll('.pane-board button, .pane-board output, .pane-board span')].map((e) => e.textContent.trim()).find((t) => /^\\d+%$/.test(t)) ?? '0').replace('%', '')),
  selected: [...document.querySelectorAll('.part.selected')].map((e) => e.dataset.part),
  undo: [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Undo')?.disabled ?? null,
  space: document.querySelector('.board.tilted') ? '3d' : '2d',
  lens: document.querySelector('[role=radiogroup][aria-label=Look] [aria-checked=true]')?.textContent ?? null,
  menu: document.querySelectorAll('[role=menu]').length,
  callout: document.querySelectorAll('.callout-panel').length,
})"""
# The middle of one of a part's pins, in the page: a press there starts a wire.
PIN = """(id) => { const hit = document.querySelector(`[data-pin^="${id}."] .pin-hit`); if (!hit) return null; const r = hit.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }"""
# How fast the fastest of the 2D board's currents' dots is moving, drawing units a second, over most of a second.
DOTS = """async () => {
  const paths = [...document.querySelectorAll('path.flow')];
  if (paths.length === 0) return null;
  const spacing = paths.map((p) => Number(p.getAttribute('stroke-dasharray').split(' ')[1]));
  const last = paths.map((p) => Number(p.getAttribute('stroke-dashoffset')));
  const moved = paths.map(() => 0);
  const began = performance.now();
  while (performance.now() - began < 800) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    paths.forEach((path, n) => {
      const now = Number(path.getAttribute('stroke-dashoffset'));
      let step = now - last[n];
      if (step > spacing[n] / 2) step -= spacing[n];
      if (step < -spacing[n] / 2) step += spacing[n];
      moved[n] += step;
      last[n] = now;
    });
  }
  return Math.max(...moved.map(Math.abs)) / ((performance.now() - began) / 1000);
}"""
# Where the sharp place is in the board's view, and how the layer round it is drawn.
SPOT = """() => {
  const blur = document.querySelector('.focus-blur');
  if (!blur) return null;
  const style = getComputedStyle(blur);
  const around = blur.getBoundingClientRect();
  return { x: parseFloat(style.getPropertyValue('--focus-x')), y: parseFloat(style.getPropertyValue('--focus-y')), r: parseFloat(style.getPropertyValue('--focus-r')), view: [around.width, around.height],
    filter: style.backdropFilter, events: style.pointerEvents };
}"""

# A part that has no cap, lever or shaft in the middle of its symbol: a press there is on the part itself.
plain = next((p for p in BOARD["parts"] if p["kind"] in ("battery", "driver", "esp32", "resistor")), None)
if plain is None:
    sys.exit("This project has no part a press in the middle of is on the part itself (a battery, a driver, an ESP32, a resistor).")
PID = plain["id"]
knob = next((p for p in BOARD["parts"] if p["kind"] == "knob"), None)


def settled(page, ms=1500):
    """Long enough for the view to have gone down (or come back), and the board to have slowed (or sped up)."""
    page.wait_for_timeout(ms)


with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True)
    # Motion on: no "reduce motion". The view glides, and the checks wait for it.
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    errors = []
    fetched = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "404" not in m.text else None)
    page.on("request", lambda r: fetched.append(r.url))
    open_project(page, URL, BOARD, PROGRAMS, wait_ms=2000)
    saved = page.evaluate(SAVED)
    box = page.locator(".canvas").first.bounding_box()
    aside = (box["x"] + box["width"] - 40, box["y"] + box["height"] - 240)

    def in_view(at):
        return box["x"] + 30 < at[0] < box["x"] + box["width"] - 30 and box["y"] + 70 < at[1] < box["y"] + box["height"] - 90

    def another():
        """Another part that's in the view now, and where: something to press that shouldn't answer."""
        for p in BOARD["parts"]:
            if p["id"] == PID or p["kind"] == "junction":
                continue
            at = page.evaluate(MIDDLE, p["id"])
            if in_view(at):
                return p["id"], at
        return None, None

    def focus_by_menu(pid):
        """Focuses on a part by its menu. If the menu that opens isn't the part's, says what it was and stops."""
        at = page.evaluate(MIDDLE, pid)
        page.mouse.move(*at)
        page.mouse.click(*at, button="right")
        page.wait_for_timeout(250)
        item = page.get_by_role("menuitem", name="Focus on it")
        if item.count() == 0:
            state = page.evaluate(STATE)
            page.screenshot(path="focus_3d-stuck.png")
            sys.exit(f"no way to focus on {pid} from its menu at {[round(v) for v in at]}: the menu has {[t.splitlines()[0] for t in page.locator('[role=menuitem]').all_inner_texts()[:6]]}; {json.dumps(state)} (picture in focus_3d-stuck.png)")
        item.click()
        page.wait_for_selector(".focus-bar", timeout=10000)

    # From the 2D board, by the part's menu.
    before = page.evaluate(STATE)
    speed = page.evaluate(DOTS)
    focus_by_menu(PID)
    page.mouse.move(*aside)
    settled(page)
    state = page.evaluate(STATE)
    check("the part's menu focuses on it, from the 2D board", state["focus"] == plain["label"] and state["blur"] == 1, json.dumps(state))
    check("nothing is lifted out into a view of its own", state["stage"] == 0)
    check("three.js isn't fetched for it", not any("/three-" in u for u in fetched))
    check("the board stays 2D, and its view has gone in on the part", state["space"] == "2d" and state["zoom"] > before["zoom"], f"{before['zoom']}% to {state['zoom']}%")
    check("it's the one part picked", state["selected"] == [PID], json.dumps(state["selected"]))
    check("in 2D it can be let go of, or taken apart (which goes to 3D for it, and hasn't yet)", state["buttons"] == ["Take it apart", "Back"] and state["space"] == "2d", json.dumps(state["buttons"]))
    slow = page.evaluate(DOTS)
    if speed and speed > 5:
        check("the board runs at about a tenth of its speed", slow is not None and 0.05 * speed < slow < 0.2 * speed, f"its fastest dots at {speed:.0f} units a second before, {slow:.1f} in focus")
    else:
        print("      (no current flowing on this board to time)")
    spot = page.evaluate(SPOT)
    here = page.evaluate(MIDDLE, PID)
    near = spot is not None and abs(spot["x"] + box["x"] - here[0]) < 40 and abs(spot["y"] + box["y"] - here[1]) < 40 and spot["r"] > 20
    check("the place kept sharp is on the part, and the rest is blurred", near and "blur" in spot["filter"] and spot["events"] == "none", json.dumps(spot))

    # Nothing else answers, and nothing on the board is changed.
    other, where = another()
    if other:
        page.mouse.click(*where)
        page.wait_for_timeout(300)
        check("another part pressed isn't picked", page.evaluate(STATE)["selected"] == [PID], other)
        page.mouse.click(*where, button="right")
        page.wait_for_timeout(300)
        check("a right-click opens no menu", page.evaluate(STATE)["menu"] == 0)
    else:
        print("      (no other part in the view once it has gone in: nothing to press)")
    for key in ("Delete", "r", "Backspace", "Control+z", "PageUp"):
        page.keyboard.press(key)
        page.wait_for_timeout(100)
    state = page.evaluate(STATE)
    check("Delete, R and undo do nothing while it's in focus", state["focus"] == plain["label"] and page.evaluate(SAVED) == saved, json.dumps(state["selected"]))

    # Letting go: Esc, then the Back button, then F (which also focuses).
    page.keyboard.press("Escape")
    settled(page)
    state = page.evaluate(STATE)
    check("Esc lets go of it, and the view is back where it was", state["focus"] is None and state["blur"] == 0 and state["zoom"] == before["zoom"], f"{state['zoom']}% (was {before['zoom']}%)")
    check("it's still the part picked", state["selected"] == [PID])
    if speed and speed > 5:
        again = page.evaluate(DOTS)
        check("the board is back to speed", again is not None and again > 0.6 * speed, f"{again:.0f} units a second")
    check("nothing was saved, and there's nothing to undo", page.evaluate(SAVED) == saved and state["undo"] == before["undo"])
    page.keyboard.press("f")
    page.wait_for_selector(".focus-bar", timeout=10000)
    settled(page, 900)
    check("F focuses on the part that's picked", page.evaluate(STATE)["focus"] == plain["label"])
    page.locator(".focus-bar").get_by_role("button", name="Back").click()
    settled(page)
    check("its Back button lets go of it", page.evaluate(STATE)["focus"] is None)
    page.keyboard.press("f")
    page.wait_for_selector(".focus-bar", timeout=10000)
    page.keyboard.press("f")
    settled(page)
    check("F lets go of it again", page.evaluate(STATE)["focus"] is None)
    # A wire half drawn: F waits for it. In focus nothing on the board is changed, and it would be left hanging.
    pin = page.evaluate(PIN, PID)
    if pin and in_view(pin):
        page.mouse.click(*pin)
        page.mouse.move(*aside)
        page.wait_for_timeout(300)
        drawing = page.locator(".pane-board .wiring").count()
        picked = page.evaluate(STATE)["selected"]
        page.keyboard.press("f")
        settled(page, 900)
        waited = page.evaluate(STATE)["focus"] is None
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check("F waits while a wire is half drawn from the picked part", drawing == 1 and picked == [PID] and waited and page.locator(".pane-board .wiring").count() == 0 and page.evaluate(SAVED) == saved, f"wires being drawn: {drawing}; picked: {picked}")
    else:
        print("      (no pin of the part in the view to start a wire from)")
    at = page.evaluate(MIDDLE, PID)
    page.mouse.move(*at)
    page.mouse.click(*at)
    page.wait_for_timeout(140)
    page.mouse.click(*at)
    page.wait_for_selector(".focus-bar", timeout=10000)
    settled(page, 900)
    check("a double press on a part focuses on it", page.evaluate(STATE)["focus"] == plain["label"])
    page.keyboard.press("Escape")
    settled(page)

    # In 3D.
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.keyboard.press("3")
    page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
    page.wait_for_selector(".view-note", state="detached", timeout=60000)
    page.wait_for_timeout(1500)
    before = page.evaluate(STATE)
    focus_by_menu(PID)
    page.mouse.move(*aside)
    settled(page)
    state = page.evaluate(STATE)
    check("in 3D the view goes down to the part's model", state["focus"] == plain["label"] and state["space"] == "3d" and state["zoom"] > before["zoom"], f"{before['zoom']}% to {state['zoom']}%")
    check("still nothing in a view of its own, and its callout is beside it", state["stage"] == 0 and state["callout"] == 1, json.dumps({k: state[k] for k in ("stage", "callout")}))
    spot = page.evaluate(SPOT)
    centred = spot is not None and abs(spot["x"] - spot["view"][0] / 2) < 60 and abs(spot["y"] - spot["view"][1] / 2) < 60 and spot["r"] > 40
    check("the model is in the middle of the view, and the place kept sharp is on it", centred, json.dumps(spot))
    check("it can be taken apart, and its pieces are listed", "Take it apart" in state["buttons"] and len(state["pieces"]) > 1, json.dumps(state["pieces"]))
    closed = state["zoom"]
    page.locator(".focus-bar").get_by_role("button", name="Take it apart").click()
    page.mouse.move(*aside)
    settled(page, 2200)
    state = page.evaluate(STATE)
    apart_spot = page.evaluate(SPOT)
    check("it's taken apart where it stands: still nothing in a view of its own", "Put it together" in state["buttons"] and state["stage"] == 0 and apart_spot["r"] > spot["r"] * 0.8, f"the view went from {closed}% to {state['zoom']}%")
    fits = apart_spot["y"] - apart_spot["r"] * 0.9 > 0 and apart_spot["y"] + apart_spot["r"] * 0.9 < apart_spot["view"][1]
    check("all of it is inside the view", fits, json.dumps(apart_spot))
    page.locator(".focus-pieces .viewer-pieces button").nth(1).click()
    page.wait_for_timeout(400)
    state = page.evaluate(STATE)
    check("a piece picked from the list shows its card", state["card"] == state["pieces"][1], str(state["card"]))
    # A press on the model: the piece under the pointer. Tried down the middle of the view until one is found.
    found = None
    middle_x = box["x"] + box["width"] / 2
    for step in range(12):
        y = box["y"] + box["height"] * (0.25 + step * 0.045)
        page.mouse.move(middle_x - 2, y)
        page.mouse.move(middle_x, y)
        page.wait_for_timeout(120)
        if page.locator(".piece-tip").count():
            found = page.locator(".piece-tip strong").inner_text()
            page.mouse.click(middle_x, y)
            page.wait_for_timeout(400)
            break
    state = page.evaluate(STATE)
    check("a press on a piece of the model picks that piece, and doesn't move the part", found is not None and state["card"] == found and page.evaluate(SAVED) == saved, f"{found} / {state['card']}")
    # The look can still be changed.
    page.keyboard.press("x")
    settled(page, 900)
    state = page.evaluate(STATE)
    check("X looks through the board, and the part stays in focus, taken apart", state["lens"] == "X-ray" and state["focus"] == plain["label"] and "Put it together" in state["buttons"], json.dumps({k: state[k] for k in ("lens", "focus", "buttons")}))
    page.keyboard.press("x")
    settled(page, 700)
    page.locator(".focus-bar").get_by_role("button", name="Put it together").click()
    settled(page, 2200)
    state = page.evaluate(STATE)
    check("put together, the view comes back in", state["zoom"] == closed, f"{state['zoom']}% (was {closed}%)")
    page.keyboard.press("Escape")
    settled(page)
    state = page.evaluate(STATE)
    check("Esc lets go of it in 3D, and the view is back where it was", state["focus"] is None and state["zoom"] == before["zoom"] and state["lens"] == "Normal", f"{state['zoom']}% (was {before['zoom']}%)")
    check("still nothing saved", page.evaluate(SAVED) == saved)

    # A knob in focus still turns by its shaft: its own working piece works.
    if knob:
        focus_by_menu(knob["id"])
        page.mouse.move(*aside)
        settled(page)
        grip = None
        for step in range(14):
            for dx in (0, -30, 30, -60, 60):
                x, y = box["x"] + box["width"] / 2 + dx, box["y"] + box["height"] * (0.18 + step * 0.04)
                page.mouse.move(x - 2, y)
                page.mouse.move(x, y)
                page.wait_for_timeout(60)
                if page.evaluate("() => document.querySelector('.canvas')?.dataset.hover ?? null") == "work":
                    grip = (x, y)
                    break
            if grip:
                break
        was = knob["props"].get("turn", 0.5)
        if grip:
            page.mouse.down()
            for i in range(1, 11):
                page.mouse.move(grip[0] + 7 * i, grip[1] - 4 * i)
                page.wait_for_timeout(16)
            page.mouse.up()
            page.wait_for_timeout(500)
        now = next(p for p in page.evaluate(SAVED)["parts"] if p["id"] == knob["id"])["props"].get("turn", 0.5)
        check("a knob in focus still turns by its shaft", grip is not None and now != was, f"{was} to {now}" if grip else "its shaft wasn't found under the pointer")
        page.keyboard.press("Escape")
        settled(page)
        page.keyboard.press("Control+z")
        page.wait_for_timeout(500)
        check("…and one undo, after letting go, puts it back", page.evaluate(SAVED) == saved)

    # Going to 2D lets go of it.
    focus_by_menu(PID)
    settled(page, 900)
    page.keyboard.press("2")
    page.wait_for_function("() => !document.querySelector('.board.tilted')", timeout=30000)
    settled(page)
    state = page.evaluate(STATE)
    check("going to 2D lets go of it, from the view as it was before the focus", state["focus"] is None and state["space"] == "2d" and abs(state["zoom"] - before["zoom"]) <= 1, json.dumps({k: state[k] for k in ("focus", "space", "zoom")}))

    # And the other way: from a focus in 2D, 3 goes to 3D, and X goes there for its x-ray. Each gets there.
    for key, lens in (("3", "Normal"), ("x", "X-ray")):
        was = page.evaluate(STATE)["zoom"]
        focus_by_menu(PID)
        settled(page, 900)
        page.keyboard.press(key)
        page.wait_for_function("() => document.querySelector('.board.tilted') !== null", timeout=30000)
        settled(page, 2500)
        state = page.evaluate(STATE)
        check(f"{key.upper()} from a focus in 2D goes to 3D, and lets go of it", state["focus"] is None and state["space"] == "3d" and state["lens"] == lens, json.dumps({k: state[k] for k in ("focus", "space", "lens")}))
        check("…from the view as it was before the focus, not from close up", abs(state["zoom"] - was) <= 1, f"{state['zoom']}% (was {was}%)")
        if key == "x":
            page.keyboard.press("x")
            settled(page, 600)
        if key == "3":
            page.keyboard.press("2")
            page.wait_for_function("() => !document.querySelector('.board.tilted')", timeout=30000)
            settled(page)

    # Take it apart, from a focus in 2D: the board goes to 3D for it, and the part is in focus there, taken apart.
    # Three times there and back: the views it comes back to are the same each time.
    page.keyboard.press("2")
    page.wait_for_function("() => !document.querySelector('.board.tilted')", timeout=30000)
    settled(page)
    flat = page.evaluate(STATE)["zoom"]
    rounds = []
    for _ in range(3):
        focus_by_menu(PID)
        settled(page, 900)
        page.locator(".focus-bar").get_by_role("button", name="Take it apart").click()
        page.wait_for_function("() => document.querySelector('.board.tilted') !== null", timeout=30000)
        page.wait_for_function("() => [...document.querySelectorAll('.focus-bar button')].some((b) => b.textContent.trim() === 'Put it together')", timeout=30000)
        page.mouse.move(*aside)
        settled(page, 2600)
        state = page.evaluate(STATE)
        spot = page.evaluate(SPOT)
        inside = spot is not None and spot["x"] - spot["r"] * 0.9 > 0 and spot["y"] - spot["r"] * 0.9 > 0 and spot["x"] + spot["r"] * 0.9 < spot["view"][0] and spot["y"] + spot["r"] * 0.9 < spot["view"][1]
        opened = (state["focus"], state["space"], "Put it together" in state["buttons"], state["zoom"], inside)
        page.keyboard.press("Escape")
        settled(page)
        tilted = page.evaluate(STATE)["zoom"]
        page.keyboard.press("2")
        page.wait_for_function("() => !document.querySelector('.board.tilted')", timeout=30000)
        settled(page)
        rounds.append((opened, tilted, page.evaluate(STATE)["zoom"]))
    check("Take it apart from a focus in 2D goes to 3D with the part in focus there, taken apart", all(r[0][0] == plain["label"] and r[0][1] == "3d" and r[0][2] for r in rounds), json.dumps([r[0] for r in rounds]))
    check(
        "…and three times there and back, the views are the same each time: apart, let go of in 3D, and back in 2D",
        len({r[0][3] for r in rounds}) == 1 and len({r[1] for r in rounds}) == 1 and all(abs(r[2] - flat) <= 1 for r in rounds),
        f"apart at {[r[0][3] for r in rounds]}%, let go of at {[r[1] for r in rounds]}%, back in 2D at {[r[2] for r in rounds]}% (was {flat}%)",
    )
    check("nothing was saved by it", page.evaluate(SAVED) == saved)
    page.keyboard.press("3")
    page.wait_for_function("() => document.querySelector('.board.tilted') !== null", timeout=30000)
    settled(page, 2500)

    # Let go of, the view goes no closer than the board does by itself: in focus it went closer than that.
    page.wait_for_selector(".view-note", state="detached", timeout=60000)
    page.mouse.move(*aside)
    settled(page, 600)
    focus_by_menu(PID)
    settled(page)
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    for _ in range(30):
        page.mouse.wheel(0, -240)
        page.wait_for_timeout(40)
    settled(page, 600)
    close = page.evaluate(STATE)["zoom"]
    page.keyboard.press("Escape")
    settled(page)
    for _ in range(40):
        page.mouse.wheel(0, -240)
        page.wait_for_timeout(40)
    settled(page, 600)
    after = page.evaluate(STATE)["zoom"]
    check("in focus the view goes closer than the board's own limit, and not once it's let go of", close > 600 and after <= 600, f"{close}% in focus, {after}% after")
    # Back out, until the part is in the view again.
    for _ in range(40):
        if in_view(page.evaluate(MIDDLE, PID)) and page.evaluate(STATE)["zoom"] <= 150:
            break
        page.mouse.wheel(0, 240)
        page.wait_for_timeout(60)
    settled(page, 600)

    # Another window in front of the board: nothing is in focus behind it.
    page.keyboard.press("2")
    page.wait_for_function("() => !document.querySelector('.board.tilted')", timeout=30000)
    settled(page)
    focus_by_menu(PID)
    settled(page, 900)
    other_tab = page.locator(".dv-default-tab", has_text="Part in 3D").first
    if other_tab.count():
        other_tab.click()
        settled(page, 900)
        page.locator(".dv-default-tab", has_text="Board").first.click()
        settled(page)
        check("another window brought in front of the board lets go of it", page.evaluate(STATE)["focus"] is None)
    else:
        print("      (no other window shares the board's place to bring in front of it)")
        page.keyboard.press("Escape")
        settled(page)

    check("no errors on the page or its console", not errors, "; ".join(errors[:3]))
    b.close()

print("all passed" if not fails else f"{len(fails)} FAILED: " + "; ".join(fails))
sys.exit(1 if fails else 0)
