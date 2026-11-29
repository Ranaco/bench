"""Shared by Bench's browser probes: opening a board in a build's Build mode with nothing on disk touched (browser
storage only), and the camera maths for tilting the board.

Probes run against a build served locally (`pnpm build`, then serve apps/web/dist) or the public site. They read
board files, and never write to your home folder.
"""
import json
import pathlib

# A plain perspective camera (the same maths as three's PerspectiveCamera with lookAt, y up), the board on y = 0,
# and the CSS matrix3d that tilts an element laid out at `k` times its size to match it. Element pixel (x, y) is
# world (x / k - w / 2, 0, y / k - h / 2): straight down from h / (2 tan(fov / 2)) is then the untilted picture.
TILT_JS = r"""
window.benchTilt = (() => {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  function project(pose, w, h) {
    const fov = 30, f = 1 / Math.tan((fov * Math.PI) / 360);
    const d = (pose.distance ?? 1) * (h / (2 * Math.tan((fov * Math.PI) / 360)));
    const polar = (pose.polar * Math.PI) / 180, azimuth = ((pose.azimuth ?? 0) * Math.PI) / 180;
    const target = [pose.tx ?? 0, 0, pose.tz ?? 0];
    const eye = [target[0] + d * Math.sin(polar) * Math.sin(azimuth), d * Math.cos(polar), target[2] + d * Math.sin(polar) * Math.cos(azimuth)];
    const z = norm(sub(eye, target));
    const up = Math.abs(z[1]) > 0.9999 ? [0, 0, -1] : [0, 1, 0];
    const x = norm(cross(up, z)), y = cross(z, x);
    return (p) => {
      const q = sub(p, eye), cx = dot(q, x), cy = dot(q, y), cz = dot(q, z);
      return [(1 + ((f / (w / h)) * cx) / -cz) * (w / 2), (1 - (f * cy) / -cz) * (h / 2)];
    };
  }
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    for (let i = 0; i < 8; i++) {
      let m = i;
      for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
      [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
      for (let r = i + 1; r < 8; r++) { const k = A[r][i] / A[i][i]; for (let c = i; c < 8; c++) A[r][c] -= k * A[i][c]; b[r] -= k * b[i]; }
    }
    const h = new Array(8);
    for (let i = 7; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < 8; c++) s -= A[i][c] * h[c]; h[i] = s / A[i][i]; }
    return h;
  }
  /** The matrix3d for an element of layout size (w k) x (h k) shown in a w x h view from `pose`. */
  function matrix(pose, w, h, k) {
    const P = project(pose, w, h);
    const src = [[0, 0], [w * k, 0], [w * k, h * k], [0, h * k]];
    const dst = src.map(([x, y]) => P([x / k - w / 2, 0, y / k - h / 2]));
    const [a, b, c, d, e, f, g, i] = homography(src, dst);
    return { css: `matrix3d(${a},${d},0,${g},${b},${e},0,${i},0,0,1,0,${c},${f},0,1)`, project: P };
  }
  return { matrix, project };
})();
"""


def read_project(folder):
    """A project's board and programs, from a folder like <home>/projects/<slug> (read only)."""
    folder = pathlib.Path(folder)
    board = json.loads((folder / "board.json").read_text(encoding="utf-8"))
    programs = {p.stem: p.read_text(encoding="utf-8") for p in sorted((folder / "programs").glob("*.ts"))} if (folder / "programs").is_dir() else {}
    return board, programs


def open_project(page, url, board, programs=None, name="Probe", wait_ms=2500):
    """Opens `board` as a Build project called `name` in a fresh browser profile's storage, and waits for its parts."""
    page.goto(f"{url}/#/")
    page.evaluate(
        """([b, programs, name]) => { localStorage.clear();
            localStorage.setItem('bench.files:projects/probe/board.json', JSON.stringify(b));
            localStorage.setItem('bench.files:projects/probe/project.json', JSON.stringify({name, edited: Date.now()}));
            for (const [id, text] of Object.entries(programs)) localStorage.setItem(`bench.files:projects/probe/programs/${id}.ts`, text); }""",
        [board, programs or {}, name],
    )
    page.goto("about:blank")
    page.goto(f"{url}/#/build/probe")
    page.wait_for_selector("[data-part]", timeout=20000)
    page.wait_for_timeout(wait_ms)


def inspector_text(page):
    loc = page.locator(".inspector")
    return " ".join((loc.first.text_content() or "").split()) if loc.count() else ""
