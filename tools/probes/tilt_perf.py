"""How fast does the board draw when it is tilted with a CSS matrix3d (the "2D board is the 3D table" idea)?

Opens a board with a circuit running (current dots and a turning motor repaint it every frame), then for each
case lays the board's SVG out `k` times larger, tilts it, and measures over a few seconds:
  - frames a second and the slowest frames, from requestAnimationFrame;
  - from a browser trace: time per second the page's main thread, the raster workers and the GPU process spend.

Usage: python tools/probes/tilt_perf.py <url> <project folder> [--software] [firefox]
  --software  turns the graphics card off (software rendering): a stand-in for a weak one.
  firefox     runs in Firefox, where only the frame timings are measured (it has no trace to read).
  --still     takes the batteries off first, so nothing on the board changes from frame to frame.
  --will-change  marks the tilted element `will-change: transform`.
"""
import json
import sys

from playwright.sync_api import sync_playwright

from common import TILT_JS, open_project, read_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL, FOLDER = sys.argv[1], sys.argv[2]
SOFTWARE = "--software" in sys.argv
FIREFOX = "firefox" in sys.argv
STILL = "--still" in sys.argv
HINT = "--will-change" in sys.argv
SECONDS = 4

# (name, pose or None for the plain 2D board, k)
CASES = [
    ("2D, as today", None, 1),
    ("tilted 50 deg", {"polar": 50, "azimuth": 20}, 1),
    ("tilted 50 deg, laid out 2x", {"polar": 50, "azimuth": 20}, 2),
    ("tilted 60 deg, 2x closer, laid out 2x", {"polar": 60, "azimuth": -30, "distance": 0.5}, 2),
    ("tilted 60 deg, 2x closer, laid out 3x", {"polar": 60, "azimuth": -30, "distance": 0.5}, 3),
    ("orbiting at 55 deg, laid out 2x", {"polar": 55, "orbit": True}, 2),
]

APPLY = """([pose, k]) => {
  const svg = document.querySelector('.canvas svg');
  const box = svg.closest('.canvas').getBoundingClientRect();
  cancelAnimationFrame(window.__orbit);
  // The tilt goes on a plain element wrapped round the SVG, as Bench will do it.
  let table = svg.closest('.probe-table');
  if (!table) { table = document.createElement('div'); table.className = 'probe-table'; svg.before(table); table.append(svg); svg.style.width = '100%'; svg.style.height = '100%'; }
  if (!pose) { table.style.cssText = 'position:absolute;inset:0'; return [box.width, box.height]; }
  const set = (p) => {
    table.style.cssText = `position:absolute;left:0;top:0;width:${box.width * k}px;height:${box.height * k}px;transform-origin:0 0;${window.__hint ? 'will-change:transform;' : ''}`;
    table.style.transform = window.benchTilt.matrix(p, box.width, box.height, k).css;
  };
  if (pose.orbit) {
    const start = performance.now();
    const turn = (now) => { set({ ...pose, azimuth: ((now - start) / 1000) * 40 }); window.__orbit = requestAnimationFrame(turn); };
    window.__orbit = requestAnimationFrame(turn);
  } else set(pose);
  return [box.width, box.height];
}"""

FRAMES = """(seconds) => new Promise((resolve) => {
  const deltas = []; let last = performance.now(); const end = last + seconds * 1000;
  const tick = (now) => { deltas.push(now - last); last = now; if (now < end) requestAnimationFrame(tick); else resolve(deltas); };
  requestAnimationFrame(tick);
})"""


def summarise(trace, seconds):
    """Milliseconds a second spent, by kind of thread, and what the main thread spends it on."""
    events = json.loads(trace)["traceEvents"]
    threads = {(e["pid"], e["tid"]): e["args"]["name"] for e in events if e.get("ph") == "M" and e.get("name") == "thread_name"}
    busy, paint = {}, {}
    for e in events:
        if e.get("ph") != "X" or "dur" not in e:
            continue
        thread = threads.get((e["pid"], e["tid"]), "?")
        name = e["name"]
        if name in ("RunTask", "ThreadControllerImpl::RunTask"):
            kind = "main" if thread == "CrRendererMain" else "raster" if "TileWorker" in thread else "gpu" if thread in ("CrGpuMain", "VizCompositorThread") else None
            if kind:
                busy[kind] = busy.get(kind, 0) + e["dur"]
        if thread == "CrRendererMain" and name in ("Paint", "PrePaint", "Layout", "UpdateLayoutTree", "Layerize", "Commit", "FunctionCall", "RecalculateStyles"):
            paint[name] = paint.get(name, 0) + e["dur"]
    per = lambda us: us / 1000 / seconds
    return {k: round(per(v), 1) for k, v in busy.items()}, {k: round(per(v), 1) for k, v in sorted(paint.items(), key=lambda kv: -kv[1])[:5]}


board, programs = read_project(FOLDER)
# Both knobs turned well off-centre, so the motors run and current flows.
for part in board["parts"]:
    if part["kind"] == "knob":
        part["props"] = {**part["props"], "turn": 0.95}

if STILL:
    gone = {part["id"] for part in board["parts"] if part["kind"] == "battery"}
    board["parts"] = [part for part in board["parts"] if part["id"] not in gone]
    board["wires"] = [w for w in board["wires"] if w["a"]["part"] not in gone and w["b"]["part"] not in gone]
    programs = {}

with sync_playwright() as p:
    args = ["--disable-gpu"] if SOFTWARE else []
    browser = p.firefox.launch(headless=True) if FIREFOX else p.chromium.launch(channel="msedge", headless=True, args=args)
    print("browser:", browser.browser_type.name, browser.version, "| graphics:", "software" if SOFTWARE else "the graphics card")
    for dpr in (1, 2):
        page = browser.new_context(viewport={"width": 1600, "height": 1000}, device_scale_factor=dpr).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        open_project(page, URL, board, programs)
        page.add_script_tag(content=TILT_JS)
        page.evaluate("hint => { window.__hint = hint; }", HINT)
        print(f"\nscreen scale {dpr}x  ({page.locator('.canvas svg *').count()} SVG elements)")
        for name, pose, k in CASES:
            size = page.evaluate(APPLY, [pose, k])
            page.wait_for_timeout(600)
            if not FIREFOX:
                browser.start_tracing(page=page, categories=["devtools.timeline", "disabled-by-default-devtools.timeline", "toplevel", "cc", "viz", "gpu"])
            deltas = sorted(page.evaluate(FRAMES, SECONDS))
            busy, main = ({}, {}) if FIREFOX else summarise(browser.stop_tracing(), SECONDS)
            megapixels = size[0] * size[1] * k * k * dpr * dpr / 1e6
            fps = 1000 * len(deltas) / sum(deltas)
            p95 = deltas[int(len(deltas) * 0.95)]
            print(f"  {name:40s} {megapixels:5.1f} MP  {fps:5.1f} fps  95% of frames within {p95:5.1f} ms, worst {deltas[-1]:5.1f} ms")
            if busy:
                print(f"      ms each second: {busy}   main thread: {main}")
        page.evaluate(APPLY, [None, 1])
        print("  page errors:", errors or "none")
    browser.close()
