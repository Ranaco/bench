# Bench

A circuit and robotics bench you build as you learn. Every lesson starts from an empty board: you place the
parts, wire them and make them work. Each lesson adds the engine features it needs, and you write the part
models yourself: the engine, screen and tests tell you when they're right.

![The workspace, Lesson 1 done](docs/screens/workspace.png)

## Run it

```sh
pnpm install
pnpm dev          # http://localhost:5180
pnpm test:watch   # engine tests, re-run on save
pnpm check        # types, lint and every test
```

The first time, open **Settings** and choose your home folder: where your own work is kept, outside this repo
(see [Your home folder](#your-home-folder)).

## The menu

![The main menu](docs/screens/home.png)

Bench opens on a main menu: **Continue** (or Start) picks up the lesson you're on, **Lessons** lists them all
with your progress (and the ones still to come, locked), **Build** lists your projects, and **Settings** says
where your work is kept. Arrow keys and Enter
work as in a game; Esc on the lesson list goes back. In the workspace, the trail at the top left
(Bench / Lessons / Light an LED) goes back up.

- **Lessons**: a goal and a list of steps, checked against the live circuit as you build. A step passes because
  the physics says so (the LED really carries 10–30 mA), not because parts sit in the right places. Progress
  and the board are saved per lesson; *Start this lesson over* clears both.
- **Build**: your projects, like a game's save slots. Each is a board with every part so far and no goals, kept as
  a folder of its own (see [Your home folder](#your-home-folder)): start a new one, or rename, duplicate or delete
  one. Click a project's name in the header to rename it.
  - **Share** (in a project's header) copies a short link to a copy of the board as it is, with its ESP32
    programs: `bench.ranax.co/s/k7Xp2mQa`. The board is kept on the site for it (`api/share.ts`, a Vercel
    function, in the project's private Blob store `bench-shares`), under a code made from the board's own hash, so
    the same board shared twice gets the same link, and anyone with a link can open its board. If the site can't
    be reached, the link carries the whole packed board after `#/open/` instead. Opening either shows what it
    holds, and only *Open a copy* adds it to your projects. A project's own part source (`parts/`) is never
    shared: part code runs on the page itself, so a stranger's would run with everything that browser keeps for
    Bench (programs run in a worker of their own). A link made on your own computer's Bench points at the public
    one, [bench.ranax.co](https://bench.ranax.co).

Each lesson and each project has its own board and undo history; Lessons and Build each keep their own arrangement
of windows. Where you are lives in the address (`#/build/night-light`, `#/lessons/light-an-led`), so a reload comes
back to the same place.

## The workspace

Everything is a window: **Board**, **Parts**, **Meter**, **Inspector**, **Graph** and **Serial Monitor** (tabs
beside the Inspector), **Code** (below the Board, when you open it), and in Lessons, **Lesson**.

- Drag a tab to move a window: into another window's tab bar, or to any edge to split. Drag the gaps between
  windows to resize them.
- The two buttons at the right of each tab bar float the window over the others (or dock it back where it
  belongs), and maximise it.
- **Windows** in the header opens and closes windows, and *Reset layout* puts everything back. The arrangement
  is saved as you change it.
- Below 900 px wide (phones), the windows stack in one scrolling column instead.

Pop-out windows (a window in its own browser window, for a second screen) are not on yet.

## On the board

- **Add part** (top right of the board, or <kbd>+</kbd> or <kbd>/</kbd> with the pointer over the board) finds any
  part as you type: by its name, by the plain word for it ("light" finds the LED, "pot" the knob, "brain" the
  ESP32), or by the value you want ("1k" is a resistor already set to 1 kΩ, "470uf" a capacitor, "9v" a 9 V
  battery, "tt" the TT gear motor). Every word typed has to match. Before you type it offers the parts you added
  last, the kinds already on the board, and every part by group. <kbd>Enter</kbd> or a click puts it where the
  pointer was (or in the middle of the view); drag it to put it somewhere else.
- **Parts** has the same groups, folding away (remembered), with a search at the top: drag a part onto the board, or
  click it to drop one in the middle of the view.
- **Circuit boards** (in Build): pick Breadboard, Perfboard, Stripboard or PCB in the row over the board, then drag a
  rectangle on the board: the circuit board fills it, true size, beside your parts. A breadboard is as long as the
  drag in whole columns and as wide as a breadboard is (with power rails if drawn wide enough), laid out as BusBoard's
  BB830, BB400 and BB170 are (holes 2.54 mm apart, 7.62 mm across the channel). A perfboard or stripboard is the
  rectangle in whole holes; a PCB, to the nearest 0.5 mm. Point at a hole and everything joined to it lights. On a
  perfboard no hole is joined to another: a wire joins a leg by going into the leg's own hole (soldered to its pad,
  0.15 mΩ of 63/37 solder: its resistivity from ALPHA's and Qualitek's sheets, the joint's shape Bench's estimate),
  or by being drawn to the leg itself.
  - **Soldering iron** (in Build). It stands in its stand at the bottom left of the board, by the meter's sockets, in
    2D and 3D; the round button beside it puts it away (stand and all) or gets it out again. Take it up by its handle
    (or <kbd>J</kbd>): in hand, its tip is at the pointer, its cable trailing back to the stand. On a stripboard or a
    perfboard a leg, or a wire's end, through a hole is loose until it's soldered: joined to nothing, not its strip or
    pad, nor a wire drawn straight to it, and the checks say which aren't soldered. Touch a hole with the iron's tip
    to solder what's in it (again to take the solder off); draw it across holes to run a line of solder along them,
    each soldered and joined to the next (a hole a quick drag skipped included). Its stand, <kbd>J</kbd> or
    <kbd>Esc</kbd> puts it back. Solder shows on the board, in 2D and 3D, and through x-ray. The Soldering iron window
    (a tab beside the Meter) counts the joints and bridges, and has *Solder them all*. A board drawn before the iron
    keeps no joints: everything in its holes counts as soldered, as it always did, and the first time the iron's used
    on it, what's in its holes is what's soldered (`layout/solder.ts`).
  - Once drawn, a circuit board is handled as a part is. Its holes are like a part's pins (a press on one starts a
    wire); the rest of it is like a part's body. Click it to select it: the Inspector says what it is, how big and
    thick, what's on it, and has its own tools. Drag it to move it with everything on it, R turns it a quarter (its
    parts, wires, cuts and tracks go round with it), Ctrl+C, Ctrl+V and Ctrl+D copy it with what's on it, and Delete
    takes it away. It's in the Project list, a box drawn round it selects it, and right-click has its menu. In 3D,
    click its slab: it glows as a selected part does, drags the same way, has a ring round it to turn it by, and a
    handle above it to raise it off the table (on a chassis, say), with everything on it.
  - Selected, it has handles at its corners and sides (in 3D, at its top's): drag one to resize it. Its holes stay where they are,
    so what's in them stays in them, and it won't shrink past what's on it. A breadboard grows a column at a time;
    dragged out across it gets power rails, dragged in it loses them (unless something's in them). A stripboard's
    strips keep running the way they did.
  - Moved over a board, a part follows the pointer a hole at a time, each leg into the hole under it (in 3D, a ring
    marks each: blue in a hole, red where a leg misses one). A leg over the channel or off the edge isn't joined to
    anything: it's drawn red, and the checks say so. A resistor's or diode's legs bend, as real leads do, to go into
    the holes under them wherever they are, from a rail to a row, say (from about its body's length plus a
    millimetre to 25 mm apart: Bench's estimates). The arrow keys move a part one hole; R turns it, its legs as
    they are.
  - Drop a part that goes into a board (a resistor, an LED, a chip…) onto one and its legs go into the nearest holes
    that take them all: it's drawn as itself, seen from above, true size (and in 3D its model stands in those
    holes). A part turns a quarter to fit if it has to (a chip to straddle the channel, an LED so its legs aren't in
    one strip of five). Drag it off the board and it's a symbol again.
  - Drag a wire from any pin into a hole, or from a hole: the board's strips join everything in them, with a
    breadboard clip's contact resistance (0.5 mΩ, Global Specialties' figure; BusBoard publishes none) or a strip's
    copper. Built on a breadboard, Lesson 1's loop lights its LED at the same 22.0 mA as drawn with wires.
  - Over a circuit board, lines cross at the hole nearest the pointer, along its row and its column. Point at a hole
    for its card: its row and column, the holes joined to it, what's in it, and its voltage.
  - The voltmeter's leads go into holes too, as a real probe's tip does: one in an empty hole reads whatever its strip
    joins. In a strip with nothing in it, the meter says its metal isn't joined to anything, so there's nothing to read.
  - A stripboard's strips can be cut: select the board, press **Cut strips** and click a hole to cut its strip there,
    as a track cutter does (click it again to join it).
  - On a PCB, a part's pads go on the 0.05 in grid, and each leg is soldered to its pad with the iron. Select the
    board, press **Draw tracks**, choose a width and drag anywhere on it, as on a real board's drawing: from a pad, a
    track's end or bare board, to another (in 3D too, on the board's top, the track shown as it's drawn). The track
    runs straight, then at 45°. It's 1 oz copper (34.8 µm thick), its resistance from its length and width. What
    it joins is whatever copper it touches, now or once a part is put with a leg on it (`layout/islands.ts`): copper
    that touches is joined, so a track run across another pad is a short, and the checks say so. Click a track for
    its length, its resistance, the pads it touches, the current it carries (the most through any piece of it) and
    what IPC-2221 says its width can carry warming 10 °C (a safe estimate), with a warning when it carries more.
  - **USB-C power** (Power, in the Parts window): a **USB-C socket** goes only on a PCB (its six pins are pads on the
    board's surface, true size, as KiCad's footprint for GCT's USB4125 has them: GND, VBUS, CC2, CC1, VBUS, GND down
    the row, the same either way from the middle). A **power bank**'s Inspector plugs its cable into a socket, one way
    up or the other (*Turn it over*), or unplugs it: three wires, VBUS, GND and CC. As a real USB-C port does, the
    power bank gives 5 V only once something pulls its CC down through 5.1 kΩ for a tenth of a second; turned over,
    its CC meets the socket's other CC pin, so a board with 5.1 kΩ on only one of them works one way up and not the
    other. The plug touches the socket's contacts whether or not the socket's soldered; the board gets the power only
    through pads that are.
  - **USB-C breakout** (Power): for any board. SparkFun's USB-C Breakout (BOB-15100), true size from its board file:
    a USB-C socket on a small board, its pins out to a row of six header pins 0.1 in apart (CC2, D+, D−, CC1, GND,
    VBUS), so it goes into a breadboard, perfboard, stripboard or PCB like any part with legs. It has the 5.1 kΩ on
    CC1 and on CC2 already, so a power bank plugged into it gives 5 V on its VBUS pin whichever way up: plug it in,
    and use VBUS and GND for anything. D+ and D− are USB data, which Bench doesn't simulate. Its pin names are printed
    beside its pins, as on the real board, kept the right way up however it's turned.
  - **USB-C plug lead** (Power): a USB-C plug on a short cable that ends in two bare wires, red (VBUS) and black (GND).
    Wire any supply to them and plug it into a socket or a breakout from its Inspector, as a power bank's cable is.
    Its plug pulls CC up to VBUS through 56 kΩ, as a plain cable's does, so a board's 5.1 kΩ sees a supply; nothing
    in it makes 5 V, so whatever's on its wires is what the board gets. Over the 5.5 V USB allows (a 9 V battery), the
    lead and the socket say so: a 5 V board needs a regulator after a bigger battery, which is what a power bank is.
  - A USB-C cable (a power bank's, a plug lead's) is drawn as a cable, in 2D and 3D, its plug in the socket's mouth;
    its three wires (VBUS, GND, CC) are in the circuit but not drawn as wires.
  - On a PCB, a track's end that touches nothing (short of a pad, on no other track) is ringed in red and listed in
    the checks. To take a track away, click it and press Delete, or right-click it; with the track tool on, a click
    on a track picks it and a drag draws a new one, and Delete never takes the PCB itself.
  - Classic mistakes are listed over the board as you make them: a part bypassed (both legs in one strip), two of a
    part's legs joined by a strip, a battery shorted (through the board's copper, or by a wire straight from its +
    to its −, which it names), a leg that isn't in a hole, a leg or a wire's end not soldered, two things in one
    hole (on a perfboard, two legs), a wire's end alone in a perfboard's hole (where it touches nothing), a track
    over a pad it shouldn't touch, two tracks crossing.
  - In 3D each circuit board is a slab as thick as the real one (a BB830 or BB400 8.5 mm, a BB170 9.4 mm, from
    BusBoard's datasheets; the others 1.6 mm, the standard board), with its holes, strips and tracks on top, and a
    breadboard's column numbers, row letters and + and − printed on it as on the real one. The
    parts on it stand on its top, and wires lie over it, stepping up at its edges.
- **Project** (a tab beside Parts) lists everything on the board by group, with each part's label, your name for it
  and its value. Click one to select it and go to it; Ctrl- or Shift-click adds it to the selection.
- Drag from one pin to another to wire them, or click one pin and then the other. Hollow pins have nothing
  attached: parts connect only through wires, never by touching.
- **Tap into a wire anywhere**: drop a wire end on the middle of another wire, or press on a wire and drag a new
  one out of it. A dot (a junction) appears where they join. Delete the tap, or the dot, and the wire heals back
  into one.
- Click a wire and its whole connection lights up: every wire and pin joined to it, all at one voltage. The
  Inspector names everything on it and gives its voltage (with a ground on the board).
- Click a part or a wire for what it's doing right now, and to change its value. Type a name for a part under its
  title ("Steering knob") and it shows on the board beside its label: *Steering knob · RV2*. The label stays,
  since Bench's messages use it; a name changes nothing electrical, and it's saved, copied and shared with the part.
- **On a phone or tablet**: one finger on empty board pans, two fingers pinch to zoom (and pan), a finger on a
  part moves it, and a finger from pin to pin draws a wire. Tap a part tile to add it in the middle of the view.
  A second finger landing while the first moves a part turns it into a pinch instead. The page scrolls from
  anywhere but the board.
- **Switches and buttons**: click a slide switch's lever to slide it to its other side (saved, and undoable). Press
  and hold a push button's cap to hold it down; it springs back up when you let go. Two fingers hold two buttons
  on a touchscreen; with a mouse, right-click a button and choose *Hold down* (or use the Inspector) to keep one
  down while you press another.
- **Knobs**: drag a knob's dial up or right to turn it towards pin 3, down or left towards pin 1 (one drag is one
  undo step), or use the slider in the Inspector. The wiper's arrow slides along the track as it turns, and the
  Inspector shows both legs: their resistance, the volts across each, and the current out of the wiper.
- **Select several**: Shift- or Ctrl-click to add or remove, or drag a box on empty board. Drag any selected
  part to move them all. <kbd>Ctrl</kbd> <kbd>A</kbd> selects everything; a click on empty board clears.
- **Right-click** a part, a wire or the selection for what you can do with it: rotate, duplicate, copy, replace a
  burnt part, delete. Right-click empty board to add a part right there (a lesson's parts, or the ones you added
  last and *Find a part…* for the rest), paste, select all, or fit the view.
- **Switch wires** (<kbd>S</kbd>, in the Inspector or on right-click): on a part with two ends (an LED, a resistor, a
  battery…), what's connected to one end goes to the other and the other way round: an LED wired the wrong way
  round, put right. On a circuit board the part turns end for end, each leg into the hole the other was in.
- <kbd>R</kbd> rotates, <kbd>⌫</kbd> deletes, the arrow keys nudge, <kbd>Ctrl</kbd> <kbd>D</kbd> duplicates,
  <kbd>Ctrl</kbd> <kbd>C</kbd> / <kbd>V</kbd> copy and paste (a copy keeps the wires between its parts), all on
  the whole selection. <kbd>Ctrl</kbd> <kbd>Z</kbd> undoes, <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Z</kbd> redoes;
  each of these is one undo step.
- **Move the view** with a right-drag, Space+drag or the middle button. The wheel zooms around the pointer. 100%
  is actual size; the zoom button frames the parts. Resizing the window keeps the scale and just shows more or
  less. (To make a plain drag on empty board pan instead of selecting, set `EMPTY_DRAG` in `BoardCanvas.tsx`.)
- Add a ground to read pin voltages (hover a pin). Without one the circuit floats: every current is still right,
  but a voltage only means something measured from somewhere.
- **Graph** plots the selected LED or capacitor (with neither selected, the first capacitor, else the first LED).
  For an LED: your model's curve, the datasheet's points, and where it is right now. For a capacitor: its voltage
  over time.
- **Spec sheet** (a tab beside the Meter, or *Spec sheet* in the Inspector) shows the selected part's datasheet:
  maker and part number, the document the numbers come from, and every number Bench simulates it with, each
  labelled with where it comes from (datasheet, standard, fitted to a datasheet graph, worked out, typical for the
  type, or an estimate). Read-only: the numbers are the real parts', read from the engine's own constants.
- **Part in 3D** (a tab beside the Board, or *See it in 3D* in the Inspector) shows the selected knob, capacitor,
  transistor or ESP32 as the real part, to scale, linked to the one on the board; with none selected, one to look at (pick
  which, and the capacitor's size). Drag anywhere to look round it, scroll or pinch to zoom. *Take it apart* lifts every piece
  clear; click a piece, or pick it from the list, to see what it does and where its shape comes from, and hide it to
  see behind it.
  - The knob: drag its shaft (or use the Turn slider, or the arrow keys) to turn it: the same turn and the same undo
    as on the board. Its carbon track is tinted in its two pieces, pin 1 to the wiper and the wiper to pin 3, with
    their resistances from `legs()`.
  - The capacitor: *Unroll the foil* pulls the anode foil, the paper and the cathode foil out of the roll, drawn
    thicker than they are and labelled so. Linked to the board, it shows the volts it's holding and the charge on its
    plates.
  - The transistor: *Take it apart* lifts the body off the lead frame, the chip and its two bond wires. *Show the
    chip's layers* sketches them beside it, magnified: collector (N) at the bottom, the thin base (P), the emitter (N)
    on top. Linked to the board, it shows the current into the base, what that lets through, and whether it's off,
    amplifying or fully on.
  - The ESP32-DevKitC: all 38 pins, named as on the real board's silkscreen, the module with its antenna past the
    board's end, the USB socket, bridge, regulator and buttons. *Take it apart* lifts the module off the board and its
    shield can off the module, showing the ESP32 chip and its flash. Linked to the board, each pin your program uses is
    labelled with what it's doing ("GPIO2 · driving HIGH"), live.
  - How every model is made (units, origin, materials, rendering, handling, physics) is in [docs/3d.md](docs/3d.md).
- **Capacitors**: pick 220 to 2200 µF in the Inspector, which shows what it's holding, the current filling or
  emptying it, and the energy stored. The **Graph** draws the selected capacitor's voltage over the last 30 s, with
  the battery's voltage and the 63 % it reaches in resistance × capacitance seconds.
- **Transistors**: the Inspector shows the current into the base and through the collector, collector ÷ base, and
  whether it's off, amplifying, or switched fully on (when the rest of the circuit, not the base, is setting the
  current: under 90 % of gain × base current, a line Bench draws). The **Graph** draws two things from your model,
  measured with the collector held at 10 V as the datasheet measures gain: collector current against the voltage on
  the base (a diode's climb), and against the current into it (a straight line, 255.9 times steeper). A dot shows
  where it is now, with a trail of where it's been: turn the knob and it rides the line, then goes flat when it's
  fully on.
- **The ESP32** (an ESP32-DevKitC, a handful of its pins: 3V3, GND, GPIO 2, 4, 5, 18, 19, 21, 32, 33 and 34) runs
  its own program (the *Program* tab in the Code window), as soon as the pins' code is written. Each ESP32 on a board
  runs a program of its own, in a worker of its own. What one prints goes to the **Serial Monitor** (the ESP32 you're
  working on: the one whose tab or program you last opened, or the first until you open one),
  with a warning whenever it read a pin that could have gone either way. The Inspector shows each pin's mode, what it
  reads (HIGH, LOW or "?"), its voltage and current; an unconnected pin says so rather than show a voltage that means
  nothing. The **Graph** draws each wired pin's voltage over the last 5 s, with the band between the datasheet's HIGH
  and LOW lines shaded: where a floating pin wanders. If the program stops (a mistake, a crash, or a loop that never
  waits, which a 3 s watchdog catches), a card says why.

Every wire is a real 10 cm jumper with its own resistance and its own current, so a hand-built loop reads a hair
under the same loop with perfect connections: about 1 µA less at 330 Ω, which is what three jumpers' 16 mΩ
should cost (a test checks it). Parts keep their state while you edit: a burnt LED stays burnt when you add a
wire, until you Replace it. Picking a new value swaps in a fresh part from the kit, and undoing a delete brings
back a fresh part too: undo edits the board, not time. Reloading the page or switching modes also starts every
part fresh and cool.

Short a battery with a wire and it shows the real current (5.3 A from the 9 V). The heat map shows the watts the
battery's own inside resistance and the wire are turning into heat, but neither has a temperature of its own yet
(only resistors and LEDs do), and batteries don't run down.

A junction is an ideal point: no resistance of its own. Tapping a wire cuts it into two pieces that share its
length (and so its resistance) in proportion to where the dot sits along the drawn wire, so an untouched tap
changes nothing (a test checks it to 9 digits). A tap never sits on a bend or a wire's end: a drop there slides
onto the straight run, and one right on a pin lands on the pin. Click either half of a cut wire and the
Inspector shows its own length and resistance.

## A car

Draw a **Car chassis** (Parts → Circuit boards): a 3 mm plate, at its true size. Whatever's on it rides on it:
a **Steering axle** at the front (a part with no wires, its two wheels turned by the servo on the car), two TT
motors at the back, each with a 65 mm wheel (the motor's Inspector: Wheel), and a battery, the ESP32 and the driver,
loose or on a breadboard on the chassis. Open **Drive** (Windows → Drive) to watch it in a 3 × 2 m room with a cone
in it: following it, from above, or looking round as you like. **Put it back** puts it where it started. Where it
drives is never saved, and never an undo step.

Its physics are Bench's own (`packages/engine/src/vehicle/`): a body on a flat floor, each tyre gripping as hard as
the floor's grip times the weight on it and no harder (it slips past that), each driven wheel on its motor's shaft
through the motor's gears (the motor feels the car, and the car the motor's rotor, 48² times as hard to turn as it is
on its own), the front wheels steered by the axle, and the walls and the cone pushing back. A car against the wall
spins its back wheels; it doesn't stall its motors. The weight of each part, and where the numbers come from, is in
`apps/web/src/car/masses.ts`; what rides and where each wheel is, in `car/make.ts`.

## The board in 3D

The buttons at the top-left of the Board (or <kbd>2</kbd> and <kbd>3</kbd>) switch it between the drawing and the
real thing: the same board tilted back into a table, with every part standing on it as a model of the real part,
to scale, and the wires as wires. Nothing is drawn twice and nothing is restarted: the selection, the meter, a
running program and undo all carry across. three.js is fetched the first time 3D is chosen. On a phone it's
the same, by finger: drag empty table to turn the view, pinch to come closer, tap a part to pick it, double-tap
(or its Focus button) to focus on it.

- **Looking round.** Drag empty table to turn the view, right-drag (or Space and drag) to slide it, scroll to
  zoom; the buttons at the top right do the same. <kbd>T</kbd> shows the 2D drawing faintly under the models.
- **Building there.** Drag a model to move its part; click one and drag its blue ring to turn it, or the handle
  above it to raise it. Point at a part to see its pins, and drag from one to another to wire them; a selected
  wire has handles to bend it. Knobs turn by their shafts, buttons press, switches flip. The meter's leads go on
  a pin's point on its model or anywhere along a wire, and the clamp closes round a wire, as on the drawing.
  Shift and drag on empty table draws a selection box: whatever is drawn inside it is selected.
- **What a part is doing.** The one part selected has a small panel beside it with the Inspector's readings, live,
  and a dial for a motor's speed or a servo's angle.
- **Heat** (<kbd>H</kbd>, in 2D too). Every part and wire in the colour for the power it's turning into heat, on
  a fixed scale from 1 mW to 10 W, as a thermal camera would show it. It's watts, worked out from what the
  circuit measures; a temperature is given only where Bench models one.
- **X-ray** (<kbd>X</kbd>). The board as a radiograph: everything see-through and grey, denser metal brighter,
  each wire its copper alone. Every part has insides to look at, drawn by Bench and said to be drawn; point at
  one to see what it is. A circuit board shows what joins its holes: a breadboard's spring clips (one under each
  column's five holes, one the length of each rail), a stripboard's copper strips broken at their cuts, a
  perfboard's pads, a PCB's tracks (`three/board/boardMetal.ts`; the clips' sizes are Bench's, as no maker prints
  them).
- **Focus** (double-click a part, <kbd>F</kbd> with one selected, or *Focus on it* in its menu; in 2D too). The
  view goes down to the part where it stands, the rest of the board goes a little out of focus, and the whole
  circuit runs at a tenth of its speed. *Take it apart* lifts its pieces clear, there on the table (asked for in
  2D, the board goes to 3D for it), and its wires go with its terminals; pick a piece from the list along the
  bottom to see what it does and where its shape comes from. Some parts add more: a knob has a slider to turn
  it and its track shows its two resistances, a capacitor's foil unrolls, a transistor's chip is drawn in layers,
  an ESP32 board's pins say what each is doing. Nothing else on the board answers until you leave, with
  <kbd>Esc</kbd>, <kbd>F</kbd> or *Back*.

The outsides of some models are reused from KiCad's and Adafruit's libraries (each credited in Settings, with
the licences beside the files in `src/three/shells`); the rest, and every part's insides, are Bench's own,
from the part's datasheet drawing. `docs/3d.md` says how it's all built and what was measured.

## The meter

One multimeter, two modes (<kbd>V</kbd> and <kbd>A</kbd>):

- **Volts** is the voltmeter. Drag the red and black leads from their sockets at the board's bottom-left onto
  any two pins, or anywhere along a wire. It reads red minus black, so swapping them flips the sign, and it
  needs no ground: a voltage is always between two points. Partway along a wire it reads in proportion between
  the wire's ends, since a uniform wire loses its voltage evenly along its length.
- **Amps** is a clamp meter: close the jaws round a wire and it reads the current along it without breaking the
  circuit. (A plain multimeter has to be wired into the loop to read current; that's a part for later.)

The reading shows in the **Meter** window and beside the sockets. With *Guess before measuring* on, each new
reading waits for your guess first. A lead on a wire that's tapped stays put on its half; one on a wire that's
deleted goes back to its socket. *Put the leads away* sends them all home.

## Every part's code

An ESP32 runs a program you write; every other part does what its source says: an LED's curve and heat, a
switch's contacts, the ESP32's own pins. Both open in the **Code** window, below the board:

- **Edit program** (in the Inspector, the Serial Monitor, or on a right-click on the chip) opens that chip's
  program. Each ESP32 has its own.
- **Edit source** (in the Inspector, or on a right-click) opens how the part behaves. In a project, what you save
  is that project's own copy, for every part of that kind in it; every other project carries on with the base.
  *Go back to the base* deletes the copy. In a lesson, the part it has you write is your lesson file; the rest are
  read-only.
- **They stay on what you asked for.** The Code window and the Serial Monitor change only when you ask: *Edit
  program*, *Edit source*, or a tab. What's picked on the board doesn't move them, so the program you're writing and
  what it prints stay in view while you push a thumbstick, flip a switch, read the other ESP32's pins in the
  Inspector, or pick nothing at all (the arrow keys push a thumbstick only while nothing is picked). With more than
  one ESP32 on the board, both windows have a tab for each, and a tab moves both. When a part is picked, the Code
  window offers *Show R1's source* rather than going there by itself. What you've typed and not saved is kept while
  the editor shows something else, the chip's tab marked with a dot, until you save it or load the file again
  (`builder/working.ts`, `code/unsaved.ts`).

To change a part in every project, change its base where it's written: the part a lesson has you write in that
lesson's file, Bench's default in Bench's code.

- **Save** (<kbd>Ctrl</kbd> <kbd>S</kbd>) and the board picks it up at once: every part running that code is rebuilt
  from it, fresh (a hot LED starts cool, a charged capacitor empty), and an ESP32 whose program changed starts it
  again from the top. The others carry on.
- The editor is VS Code's (Monaco), with Bench's own engine as its types: autocomplete on `import … from 'bench'`,
  docs on hover, and red squiggles on mistakes. A name you haven't imported yet is offered too, labelled with where
  it comes from, and picking it adds the import; Ctrl+. on one it can't find offers to import it. Imports are always
  by Bench's names (`'bench'`, `'bench/arduino'`, …), never a path into the engine: Monaco's own TypeScript worker
  doesn't ask for these, so the Code window runs its own (`src/code/ts.worker.ts`). Vim keys are a switch in
  **Settings**.
- A file saved in your own editor (nvim, VS Code) comes in the same way. If you've unsaved changes in the Code
  window too, it asks which to keep.

Which code a part runs, the first of these that's there:

1. **the project's own source**, from *Edit source*;
2. the base:
   - in a project (**Build**): **Bench's default**, always. Every part there is written, whether or not you've done
     the lesson that teaches it.
   - in a lesson: **your lesson code** while the lesson that introduces the part isn't finished (and always in that
     lesson), then **Bench's default** once you've finished it. A part from a lesson still to come (the ESP32
     board's regulator, in Lessons 6 to 8) runs **Bench's default**: you haven't got there yet.

Before new code runs on the board it gets a trial run in a worker: built into a part in a small circuit and run for
a few milliseconds. Code that doesn't finish in 2 s (a loop that never ends) is refused, with a card saying so,
rather than freezing the page. If Bench ever stops while running your code anyway, it comes back with your code
paused and a button to run it again.

### Writing a part in a lesson

Each lesson introduces one part you write yourself: you start from a stub, its jobs in the comment at the top, and
the lesson's **Your turn** card opens it in the Code window. Your file lives in your home folder
(`lessons/led.ts`, …); the stubs you start from are in this repo:

```
packages/engine/src/
  lesson-1-light-an-led/led.ts    your LED
  lesson-2-switches/switch.ts     your switch: one pair of contacts, closed or open; the push button is one,
                                  and the slide switch is two of them
  lesson-3-knob/potentiometer.ts  your knob: two resistors sharing a wiper (legs() is written for you)
  lesson-4-capacitors/capacitor.ts  your capacitor: the first part that remembers (its charge, tick to tick)
  lesson-5-transistors/transistor.ts  your transistor: two diodes, and a current one of them steers (its curves
                                  and leads are written for you)
  lesson-6-microcontroller/gpio.ts      your microcontroller pin: input, pull-up, pull-down or output, and what it
                                        reads; program.ts beside it is the program Lesson 6 starts from
  lesson-7-motors/motor.ts        your motor: a resistor, a generator pushing back, and a coil (turning its
                                  shaft is written for you)
  lesson-8-direction/driver.ts    your motor driver's logic, drive(): which way each output goes, from its pins
                                  (the switches, diodes and reading the pins are written for you)
  lesson-9-power/regulator.ts     your ESP32 board's regulator, regulate(): the volts it puts out for the volts
                                  coming in (its pass switch and its own draw are written for you)
  lesson-10-steering/servo.ts     your servo's aim(): where its arm goes for the pulses it gets, at its own speed
  lesson-11-car/axle.ts           your steering axle's steer(): how far each front wheel turns for the servo's arm
                                  (Ackermann: the inner wheel more), and its stops
  parts/                          built in: battery, resistor, wire, ground, junction, supply, slide switch,
                                  electrolytic (your capacitor, plus the leak its datasheet allows), diode
```

Bench's own code for each of them, the default a part runs in Build and once its lesson is finished, is in
`packages/engine/src/models/<part>/default.ts`. The tests mirror the lessons, in `packages/engine/test`, and run
twice: against Bench's default, and against your file in your home folder, loaded exactly as the board loads it.

1. The comment at the top of the part's file explains what it does and what to write. `parts/resistor.ts` and
   `parts/battery.ts` are worked examples.
2. Run `pnpm test:watch`. Your part's tests show as "todo" until you start, then check your code against its
   datasheet.
3. Save, in the Code window or your own editor, and your part is in the circuit at once.

## Your home folder

Your own work is kept in a folder you choose in **Settings**, outside this repo: it's yours, so you can make it a
git repo of its own. Bench reads and writes it through `pnpm dev` (only on this machine, and only inside that
folder):

```
<home>/
  lessons/<part>.ts                 the part code you write in lessons
  projects/<name>/project.json      a project: its name, and when it last changed
  projects/<name>/board.json        its board
  projects/<name>/programs/<id>.ts  each ESP32's program
  projects/<name>/parts/<part>.ts   a part's source, edited for this project only
  tsconfig.json                     so your own editor understands `bench` too
```

Code anywhere in it imports from `bench` (the engine), `bench/arduino` (a program's functions) and `bench/<part>`
(another part's code, as this project runs it). A build of Bench with no dev server behind it (on your phone, say)
keeps the same files in that browser instead. Lesson boards and lesson progress are kept in the browser.

**Settings → Your work** puts it all in one file, *Save a backup*: your lesson code and lesson programs, each
lesson's board and progress, every project, and your settings. *Restore a backup…* brings one back, here or in
another Bench (from your computer's to the one on the web, or another browser): it says first what it holds and
which projects it replaces, then writes only Bench's own paths and settings. A project comes back whole (its folder
is emptied first); everything not in the backup stays.

## How the engine works

`packages/engine` is plain TypeScript with no DOM, so the screen, tests and future builds all drive the same code.

- **Solver.** Modified nodal analysis: one equation per node, plus one per voltage source, solved by Gaussian
  elimination with pivoting. Nonlinear parts (diodes, LEDs) are handled by Newton's method, with junction-voltage
  limiting so exponentials can't overflow, and a convergence test on both voltage and current. A junction
  carrying only picoamps of leakage (an LED on a half-wired board) counts as settled once its voltage stops
  changing its current by more than the solver resolves, 1 pA: its voltage can't be pinned to the nanovolt there.
- **Time.** `step(dt)` advances in fixed 1 ms ticks and carries the remainder, so results don't depend on frame
  rate. Parts only react (`settle`) after a solve that converged. Every stamp and reading carries the tick length
  (`dt`), even a solve straight after an edit, which answers for one tick from now. Each part's current is read
  from the solve before anything reacts to it, so it describes the same moment as the voltages.
- **Small steps.** A coil's current can change far faster than a tick: a motor's winding lets go of its current in
  millionths of a second. A part that can says so (`fast`), and after anything sudden (a program writing a pin, a
  button pressed or let go, a part or wire added or taken away: `circuit.changed()`) the next tick is solved in
  steps that start at 10 ns and double until the tick is done, about 17 solves instead of one. Everything else
  still happens once a tick, and a board with nothing fast on it steps exactly as before (a test checks it bit for
  bit). With a whole tick as one step, a coil switched off would look as if its current had simply stopped.
- **Breakdown.** Bench's transistor breaks down past its rated collector-emitter voltage: a junction's curve moved
  up so that, with its collector lead, it carries 10 mA at exactly 40 V, the datasheet's own test (BVCEO, 40 V at
  the least, at 10 mA). It's what a coil's kick runs into with no diode across it. The transistor keeps the
  highest voltage it's seen, since a kick lasts far less than a frame. The peak it shows doesn't depend on how
  small the steps are (a test checks 10 ns, 3 ns and 1 ns agree to the hundredth of a volt).
- **Capacitors.** Over one tick a capacitor is a conductance of farads ÷ dt plus a fixed current that holds it at
  the voltage it ended the last tick on (backward Euler). It's exact for the arithmetic it does and close to the
  smooth curve while resistance × capacitance is much longer than a tick: through 1 kΩ, 1000 µF fills to 63 % in
  1 s to within 0.03 %. Straight across a battery (R × C around a tick) it ends at the right voltage, but the
  first few milliseconds of the rush aren't the true shape.
- **Controlled currents.** A transistor needs a current between two nodes set by the voltage between two others
  (`controlledCurrent`). It's straightened around its guess like a junction, and the one matrix entry it adds
  isn't mirrored across the diagonal, which elimination with pivoting doesn't mind. Guesses are kept per part and
  per pair of nodes, so a junction and the current it steers always share one (a test checks a current mirror
  copies a diode's current to 1 part in 10⁹).
- **Resistance between two nodes.** `resistanceBetween(a, b)` solves the last solve's equations once more, every
  source off, with 1 A pushed in at one node and out at the other: the ohms the rest of the circuit presents
  between them. A microcontroller pin's leak check measures pin to the chip's own GND, never to the solver's ground:
  on a board with no ground symbol, every node hangs off the solver's 1 TΩ leaks.
- **Programs.** A program runs on the circuit's clock: each 1 ms tick the circuit is solved, then the program runs if
  it's due, against what the pins read at that moment, and what it writes reaches the circuit on the next tick. It
  only ever sees a snapshot and gives back writes, plain data, so it runs in a worker (where a loop that never
  waits can be stopped) and, for the tests, on Bench's own thread, with the same runner. A loop() that waited in
  delay() goes straight round, as on a real chip; one that didn't runs once a millisecond. A missing `await` is
  caught twice: lint flags it as you type, and the runner names it if it runs.
- **Parts.** A part describes itself with conductances, current and voltage sources, junctions, controlled
  currents and private internal nodes. `ThermalMass` turns power into temperature exactly, so heat and burn-out follow real thermal resistance.
- **Checks.** `circuit.audit()` measures Kirchhoff's current law at every node and the power balance of the whole
  circuit. Every test circuit asserts both.

### Where the numbers come from

| Part | Source |
| --- | --- |
| Red LED | Kingbright WP7113ID datasheet (V.14A, January 2026): VF 1.9 V at 10 mA, 30 mA DC, Rth JA 560 °C/W, Tj 125 °C. Ideality 2.8 and series resistance 6.6 Ω are fitted to its I–V graph (about 15 mV RMS error). |
| ¼ W resistor | Typical carbon film rating: 0.25 W up to 70 °C, derated to zero at 155 °C, so 340 K/W. Not checked against one specific datasheet. |
| 9 V battery | Energizer 522 engineering data (EBC-1108E): internal resistance 1.75 Ω fresh (its chart rises to about 12 Ω when flat); 9.35 V from its fresh 9.3 V under light loads. |
| AA cells | Energizer E91 datasheet (EBC-1102Q): "150 to 300 milliohms (fresh)", the middle used; 1.5 V from its test curves. |
| Wires | Worked out, not guessed: resistance = copper's resistivity (IEC 60028: 1.7241 × 10⁻⁸ Ω·m at 20 °C, +0.393 %/°C) × length ÷ cross-section (AWG sizes from ASTM B258). The "wire" setting is a 10 cm 22 AWG jumper, about 5.4 mΩ. |
| USB | 5 V (the USB standard), through a 1 m cable with 28 AWG copper power wires: about 0.43 Ω, from the wire maths above. |
| USB-C power | The CC rule a port follows: it pulls CC up with Rp, 56 kΩ to 5 V (Chromium's notes on USB-C, for default USB power; TI's TUSB320 does the same with an 80 µA source, datasheet SLLSEN9F §6.5); a sink pulls it down with Rd, 5.1 kΩ (TUSB320: 4.6–5.6 kΩ), holding it about 0.42 V; under 1.6 V it's attached (TUSB320's VTH_DFP_CC_USB, 1.51–1.64 V), once that's held for tCCDebounce, 100–200 ms (USB Type-C specification Table 4-31, as Zephyr's usbc_tc.h quotes it: Bench waits the least). Then 5 V through the same cable as USB above. Off, its VBUS switch is open (a gigohm: Bench's figure for "open") on a source at 0 V, so VBUS reads nothing and a board's own supply on VBUS isn't loaded. Its heat is what its cable and its CC pull-up lose. Not modelled: a powered cable's Ra, the port's current limit (a default-power port promises 500 or 900 mA; Bench's gives what's asked), and the socket's VBUS and GND pairs are joined even with nothing plugged in. The cable is drawn as a cable, its plug's nose in the socket's mouth; the plug's and the cable's sizes are drawn (no printed figure found). The socket: KiCad's footprint USB_C_Receptacle_GCT_USB4125-xx-x_6P_TopMnt_Horizontal (after GCT's drawing usb4125.pdf, which Bench couldn't read): pads 0.7–0.8 × 1.2 mm, the body 8.94 × 6.8 mm. Its height isn't printed and KiCad has no 3D model of it: drawn 3.2 mm. The power bank's case and cell are drawn, by eye. The breakout: SparkFun's board file for BOB-15100 (USB-C-Breakout.brd, v10, on SparkFun's GitHub): its outline, 21.59 × 12.7 mm; its header's pins and their order; R1 and R4, 5.1k 0603, from CC2 and CC1 to GND; the socket's outline and how far its mouth reaches past the edge (1.3 mm); its two 3.3 mm mounting holes. Its product page gives 22.1 × 14 × 4.9 mm overall. The board's thickness (1.6), the socket's height (the page's 4.9 less that), the header's size and the inside of the socket are drawn. SparkFun sells it without a header: Bench's has one soldered on. The plug lead: its plug's 56 kΩ pull-up to VBUS is a plain cable's Rp, as above; VBUS over 4.75–5.5 V, what USB 2.0 and 3.1 hold VBUS to at the connector (TI's TPS25810-Q1 datasheet, SLVSD95, power supply recommendations), is flagged. Its sleeve, wires and their ends are drawn, no one maker's. |
| Slide switch | E-Switch EG1218 drawing (P040040 rev C, 10/30/07): SPDT, non-shorting, 0.2 A at 30 V DC, contact resistance 50 mΩ max, insulation resistance 100 MΩ min. Modelled at those limits: 50 mΩ closed, 100 MΩ open. |
| Push button | E-Switch TL1105 datasheet (dated 2.28.2018), a 6 mm tact switch: 50 mA at 12 V DC, contact resistance 100 mΩ max, insulation resistance 100 MΩ min. Modelled at those limits. |
| Estimates | LED and resistor heat capacities, and the resistor's burn temperature. Not on datasheets. |
| Knob | Bourns PTV09 datasheet (REV. 01/25), a 9 mm carbon potentiometer: 10 kΩ ±20 % (the nominal is used); residual resistance "500 ohms or ±1 % max." (500 Ω is used, the most it allows; a real one may leave much less); linear taper B0, a straight line from 5 % to 95 % of the rotational travel; mechanical angle 280°; 0.05 W; 20 V DC. |
| Knob in 3D | The PTV09A-4 drawing (rear mount, no bushing) with the 15 mm F-type shaft, and the datasheet's recommended board layout. Sizes printed there are used as printed: body 10.0 mm wide and 6.8 mm deep, its top 5.5 mm from the shaft's centre; shaft 6.0 mm across, its tip 15 mm up, with a 6 mm flat leaving 4.5 mm; a collar 1.1 mm deep; the metal ears 11.4 mm across, their legs 2.0 mm wide reaching 3.8 mm below the body, into slots 10.6 mm apart; pins 2.5 mm apart, 7.0 mm from the shaft's centre, 1.5 mm wide where they leave the body. The pin tips are drawn 0.8 × 0.5 mm so they fit the layout's 1.0 mm holes (the A-4 drawing doesn't print them). The rest of the outside is scaled off the drawing. The shaft's flat faces 40° clockwise from the top at full anticlockwise, and the pins in the middle, as drawn. Pins are numbered 1, 2, 3 from the left with the pins towards you, as in the board layout; the taper graph has pin 1 to pin 2 growing as the knob turns from its anticlockwise end. The inside (track, wiper, rotor, silver ends and ring) isn't on the datasheet: it's an illustration of how carbon knobs are built, and the 3D view says so. |
| Capacitors | Nichicon UVR series datasheet (CAT.8100M), 25 V row: 220, 330, 470, 1000 and 2200 µF, ±20 % (the nominal is used). Leakage is its "after 2 minutes at rated voltage" column, 0.01 × µF × V µA, treated as a resistance across the capacitor worked out at the rated voltage (25 V ÷ that), the worst it may be: every one then empties itself with a 100 s time constant. tan δ, ripple current, case size and leads are shown on the spec sheet, not simulated. |
| Capacitor in 3D | The UVR datasheet's row for each size (case φD × L, lead spacing P, lead diameter φd) and its radial lead drawing (leads "15 min.", the + lead "4 min." longer: the model uses those minimums; a pressure relief vent; a PET sleeve, black with white print). The inside follows Nichicon's technical notes (CAT.8101H: two aluminium foils with electrolyte-soaked paper between, wound and sealed with rubber; foils 0.02–0.11 mm, oxide about 1.3–1.5 nm per volt), drawn as an illustration with the layers exaggerated. The can's groove and the vent's score lines are drawn the way KiCad's model generator draws them; the − stripe's look is drawn too. |
| Transistor | PN2222A (TO-92, legs E B C), sold by onsemi now as the KSP2222A. The model is the SPICE model printed on Fairchild's PN2222A datasheet (Rev. A1, August 2004), cut to its DC core: Is 14.34 fA, Bf 255.9, Br 6.092, Rb 10 Ω, Rc 1 Ω (Ebers–Moll, both junctions' emission at 1). Limits from onsemi's KSP2222A datasheet (Rev. 2, October 2023): IC 600 mA (Fairchild's 2014 PN2222A sheet says 1.0 A; the newer, lower figure is used), VCEO 40 V, PD 625 mW. The tests hold the model to that sheet: hFE at each of its test currents, VCE(sat) at most 0.3 V and VBE(on) 0.6–1.2 V at 150 mA (the model: 0.18 V and 0.94 V), 1.0 V and 2.0 V at 500 mA (0.53 V and 1.32 V), and ICBO under 10 nA at 60 V. |
| Transistor in 3D | onsemi's TO-92 drawing for the KSP2222A's straight-lead case, "TO-92 3 4.825x4.76", case 135AN (98AON13880G, 31 July 2016). It prints each size as a range, and the model uses the middle, as the drawing's own name does: body 4.76 wide, 4.825 tall and 3.62 deep, its round back 2.395 behind the legs; legs 0.46 × 0.41 mm, 14.41 mm long, 1.27 mm apart (exact). The round's radius is half the width, as drawn, and the flat face's position is worked out from the depth. The drawing gives no height above a board, so it's drawn sitting on it. Leg 1 is the emitter, 2 the base, 3 the collector, from the left facing the flat side (KSP2222A, page 1); top mark PN2222A (Fairchild's PN2222A sheet). The inside is on no datasheet: the lead frame, chip and wires are an illustration. The chip is drawn on the collector's leg because a transistor chip's bottom layer is its collector (Wikipedia, "Bipolar junction transistor": a 2N2222's die is "made in layers with the collector at the bottom"); the layers are a sketch of their order, not their sizes. Silicon and gold are physicallybased.info's measured colours; the wire's metal isn't published, so gold is only how it's drawn. These legs are 1.27 mm apart, so they won't sit in a breadboard's 2.54 mm holes without spreading; onsemi's formed-lead case 135AR spreads them, for later. Not checked against KiCad's TO-92 model. |
| Motor | Faulhaber 1516 T 009 SR, a 15 mm DC micromotor with precious-metal brushes: series 1516 … SR datasheet, edition 2026 Jul. 28, the 9 V column. R 32.5 Ω, L 229 µH, kM 6.25 mNm/A, MR 0.12 mNm (friction), J 0.42 g·cm², I0 19.3 mA, n0 12 900 rpm, MH 1.61 mNm, IN 0.18 A, nmax 15 000 rpm. Chosen over a hobby gear motor because its sheet gives every number a model needs: the TT motor's, Pololu's micro metal gearmotors' (Rev 6.2, February 2026) and Mabuchi's FA-130's give speeds and currents but no inductance or inertia. The sheet agrees with itself to within 1 % (tests check: no-load speed, stall torque, friction against no-load current, speed constant against torque constant). On the 9 V battery it reaches about 13 280 rpm on 19.2 mA, and draws 273 mA held still. |
| Diode | Vishay 1N4007 (datasheet 88503, revision 29-Apr-2020; it lists freewheeling diodes among its uses): IS 14.37 nA, N 1.808, RS 41.5 mΩ from Vishay's own SPICE model (www.vishay.com/docs/89789/1n4007.txt; Vishay's 2024 1N4004 model has the same forward numbers). 0.89 V at 1 A, inside the datasheet's 1.1 V. Rated 1 A average, 1000 V reverse: warned, not simulated. |
| Motor driver | Toshiba TB6612FNG datasheet, the 2008-05-09 edition as Pololu hosts it (www.pololu.com/file/0J86/TB6612FNG.pdf; Toshiba's own server refuses scripted downloads, and its reissue is dated 2026-05-13). p.2: 200 kΩ pull-down on every input. p.3: VM 2.5–13.5 V and VCC 2.7–5.5 V operating, 1.2 A average a channel (3.2 A for one 10 ms pulse). p.4: the truth table. p.5: VIH from 0.7 × VCC, VIL up to 0.3 × VCC; ICC 1.1 mA at 3 V, at most 1 µA in standby; an upper and a lower switch together drop 0.5 V at 1 A and 0.15 V at 0.3 A (0.5 Ω); output leakage at most 1 µA at 15 V; regenerative diodes 1 V at 1 A; low-voltage lockout at 1.9 V, back at 2.2 V (designed values). Bench's own, and they say so: the 0.5 Ω split evenly between the two switches, and the diodes' curve put through their one point with N = 1. The table leaves out IN1 and IN2 both LOW with PWM LOW; Bench keeps that stopped. The sheet doesn't say which supply its lockout watches; Bench takes VCC. Braking through PWM's off-time takes the motor to about half speed at half on (about 5 960 rpm at 5 ms on, 5 off), where Lesson 7's transistor and diode left it at about 12 200 rpm (tests check both). From full speed, braking stops it in about 95 ms; coasting takes about 490. |
| Regulator | Advanced Monolithic Systems AMS1117 datasheet (ds1117.pdf, last changed 2009-08-27), the AMS1117-3.3 rows at 25 °C: 3.300 V typical (3.201–3.399 V), load regulation 7 mV typical from no load to 0.8 A at 4.75 V in (so 8.75 mΩ of output resistance), dropout 1.1 V typical (1.3 V most) at 0.8 A, quiescent current 5 mA typical at 4.8 V in, current limit 0.9 / 1.1 / 1.5 A, input 15 V absolute maximum. The pass switch only ever lets current flow from input to output, and Bench keeps whatever regulate() asks for between nothing and its input, so wrong code can't make power. |
| ESP32 board's power | The DevKitC V4 schematic (2020-02-25): the 5V header pin is EXT_5V, the regulator's input; USB's 5 V reaches it through a BAT760 Schottky. BAT760: Diodes Inc. DS30498 Rev. 11-2 (November 2026), 245 / 320 / 495 mV typical at 10 mA / 100 mA / 1 A, which its junction (Is ≈ 1.5 µA, N ≈ 1.07) and series resistance (≈ 0.12 Ω) are fitted through to microvolts; 1 A, 30 V. The chip: ESP32 Series Datasheet v5.3, 30–68 mA with both cores at 240 MHz and the radio off; Bench draws the top, as the resistance that takes 68 mA at 3.3 V. Brownout: ESP32 Technical Reference Manual v5.9 §9.3.5, level 0 = 2.43 V, which Arduino and ESP-IDF set; ESP-IDF's handler prints "Brownout detector was triggered" and resets. The time from power back to setup() isn't published: Bench's estimate is 0.3 s. On USB the 5V pin sits at about 4.67 V, and 3V3 within a millivolt of 3.3 V. |
| TT gear motor | Adafruit's product 3777 ("DC Gearbox Motor - TT Motor", 3–6 V, gears 1:48): its maker publishes no datasheet, so the model is fitted to Adafruit's bench test of one motor (no load: 150 mA at 120 rpm on 3 V, 155 mA at 185 on 4.5 V, 160 mA at 250 on 6 V; held still 1.1, 1.2 and 1.5 A). R 3.75 Ω is the 4.5 V stall; k 4.18 mV per rad/s is the three no-load runs averaged, and lands each within 5 %; friction is what 160 mA pays for at 6 V. Its 3 V and 6 V stalls then come out 0.80 and 1.60 A, against 1.1 and 1.5 A measured: "there will be variation from motor to motor", the page says. Two are Bench's estimates and say so: the inductance (0.2 mH: it only sets how fast the current rises, in about 0.05 ms) and the rotor's inertia (1.6 × 10⁻⁷ kg·m², a rotor about 13 mm across and 12 mm long, mostly iron: up to speed in a few tens of milliseconds). |
| AA packs | Four Energizer E91s in a holder, fresh: 6.0 V and 0.9 Ω (the E91's numbers above, four times). Worn: read off the Energizer Alkaline Handbook's fig. 10 (an AA at 50 mA, its resistance measured by a 1 s pulse): about 40 hours in, a cell is near 1.2 V and its resistance has risen from about 0.13 Ω to about 0.5 Ω, so 4.8 V and 2.0 Ω for four. Curve readings, so approximate. Worked out by hand and checked by the tests: on the fresh pack a TT motor starting pulls the pack to about 4.9 V and 3V3 holds; on the worn one, to about 3.2 V, 3V3 falls to about 2.1 V, and the chip browns out, restarts, and does it again; with its own pack, the motor runs and the board never browns out. |
| Servo | TowerPro SG90 (the blue 9 g micro servo). TowerPro publishes no datasheet PDF: its product page (towerpro.com.tw/product/sg90-7) gives "Operating voltage: 4.8v" and "Operating speed: 0.1sec/60degree(4.8v)", and TowerPro, answering a review there, "Voltages from 4.8V – 6V are fine" (past 6 V, Bench warns). The one-page "SG90 9 g Micro Servo" sheet copied everywhere gives the pulses: 1.5 ms the middle, about 1 ms and 2 ms the two ends, about 180° of travel, 10 µs dead band (TowerPro's pages say 1 µs; and 0–150° of travel, with no pulses for it). Its current isn't published, so Bench uses FEETECH's FS90 datasheet, a 9 g servo of the same kind: 5 mA holding, 100 mA turning with no load, at 4.8 V. Speed scales with the supply (the FS90 is 0.12 s at 4.8 V and 0.10 s at 6 V, near enough in step). Estimates, and labelled so: it stops turning below 3 V, and its signal input is 100 kΩ. The program's `Servo` copies the ESP32Servo library (3.2.1): attach(pin) means 544–2400 µs for 0–180°, a value of 500 and up is microseconds, and each pulse is cut to its 10-bit timer's 19.5 µs ticks, so write(90) sends 1464.8 µs and read() gives 89. With the SG90's own range, attach(pin, 1000, 2000), and setTimerWidth(16), write(90) lands within a few hundredths of a degree of the middle. |
| ESP32 | Espressif's ESP32 Series Datasheet v5.3, Table 5-3 (DC characteristics at 3.3 V, 25 °C): HIGH at or above 0.75 × VDD, LOW at or below 0.25 × VDD, up to 50 nA of leakage, 45 kΩ pull-up and pull-down (typical). The output's drive is the table's typical figures, which it only gives at maximum drive strength: 40 mA out at 2.64 V or above, 28 mA in at 0.495 V; as resistances, 16.5 Ω and 17.7 Ω. Supply 3.3 V, at most 3.6 V. Which pins have an ADC, and which, from its pin table; GPIO34 to 39 "are input-only… no output driver or internal pull-up/pull-down". |
| analogRead() | Arduino's analogRead() gives the converter's raw number; Bench finds it by running ESP-IDF v5.3's own ESP32 calibration, components/esp_adc/esp32/adc_cali_line_fitting.c (Apache-2.0), backwards. At attenuation 3, where arduino-esp32 starts every pin (esp32-hal-adc.c: `__analogAttenuation = ADC_11db`; 150 to 2450 mV, ESP32 datasheet v5.3 Table 4-4): a straight line from 142 mV (ADC1) or 128 mV (ADC2) at about 0.81 mV a step up to reading 2880, then its measured lookup tables. The chip is exactly at the driver's "ideal" 1100 mV reference; each real chip's eFuse records its own difference from that. The lookup tables are on by ESP-IDF's default (CONFIG_ADC_CALI_LUT_ENABLE). |
| ESP32 in 3D | Espressif's ESP32-DevKitC V4 dimension drawing (esp32_devkitc_v4_dimensions.pdf): board 27.94 × 48.26 mm, rows 25.40 mm apart, pins 2.54 mm apart, 1.30 and 1.29 mm from the edges, the antenna 6.04 mm past the end, the pin names. The drawing outlines the longer WROVER module that also fits; Bench draws the common ESP32-WROOM-32E from its datasheet (v2.1, Figure 10: 18 × 25.5 × 3.1 mm, a 0.8 mm module board, a 15.8 × 17.6 mm shield can) from the same antenna end. The chip is the ESP32-D0WD-V3, QFN 5×5 (ESP32 datasheet v5.3). The regulator (AMS1117-3.3) and USB bridge (CP2102N) are named on the board's schematic; their sizes, the USB socket's and the buttons' are scaled off the drawing. Heights (the board's, the headers', the parts') aren't on any drawing: drawn, and the 3D view says so. |
| Simplifications | The LED dies the moment its junction passes 125 °C; a real one dims and degrades first. One thermal mass per part, not a die-and-package chain. Switch contacts don't bounce yet (that matters once a microcontroller reads them), and past their rating Bench only warns: neither datasheet says how long they'd last. A knob's 0.05 W is checked against the whole track's heat; when only part of the track carries the current, that part runs hotter than the check knows. It only warns too: no heat data. A capacitor has no series resistance (its tan δ is far too small to show at these speeds), its leak is a plain resistance though a real one's falls as it sits charged, and charged the wrong way round it only warns: the datasheet gives no numbers for that. The transistor drops the SPICE model's high-current roll-off (Ikf), low-current leakage (Ise, Ne), Early effect (Vaf), capacitances and temperature terms: its gain is a flat 255.9, inside every datasheet limit but higher than a real one at hundreds of milliamps. Past its ratings it only warns: its heat isn't modelled yet. It breaks down collector to emitter (see How the engine works), as sharply as a junction can turn on: the datasheet gives only the least voltage and one current. Its other breakdowns (collector-base, emitter-base) aren't modelled. A coil's kick into it only warns: the energy in this motor's winding is tens of nanojoules running and about 8.5 µJ held still, and the datasheet gives no avalanche rating to judge it by. The motor's heat isn't modelled: its rated current is a limit for good, so Bench doesn't warn at the start surge, and held still it only says it's drawing more than it can take for long. Its friction is one fixed torque (the datasheet's MR), and nothing loads its shaft but a finger holding it still: with nothing to turn, it coasts through a PWM off-time. The motor driver's dead time (50 and 230 ns) and switching times aren't modelled, its outputs follow its inputs one small step later, its heat and thermal shutdown (175 °C) aren't modelled, and past 1.2 A it only warns. The ESP32's regulator needs the same 1.1 V of room at every load (the datasheet gives only the 0.8 A figure; a lighter load needs a little less), its current limit and heat aren't modelled, and the board's capacitors (22 µF in and out) aren't either: they'd hold the 3V3 rail up for well under a millisecond. The chip's draw is a fixed resistance, the same running, starting up or held in reset, and its pins' HIGH and LOW lines don't move with its supply. Its pins' 2 pF isn't modelled, its ADC reads as the ideal chip (real ones differ by up to ±6% from one another uncalibrated, and are within ±60 mV calibrated: datasheet section 4.9.1, Table 4-4), and its output drive is the typical figure at maximum strength, the only one the datasheet gives. Its pins have no input protection: past −0.3 V or VDD + 0.3 V (the datasheet's limits) Bench warns, but nothing clamps the pin as a real chip's protection would, so a pin nothing holds can float anywhere, and Bench just calls it floating. A pin in the band between LOW and HIGH, or one its leak could tip, reads as the nearer side, flagged; a real chip could give either. What a program writes reaches the circuit a millisecond later, not microseconds; and a loop() that never waits runs once a millisecond, not millions of times a second. Contact bounce isn't simulated: neither push button's datasheet the kit could use gives its shape. |

### Not modelled yet

A coil on its own (an inductor) isn't a part yet: the motor's winding is the only one. Temperature doesn't yet shift the LED's curve, and batteries don't run down.

A servo's pulses aren't drawn as a waveform: a 1–2 ms pulse is shorter than Bench's 1 ms step, so the servo is given each pulse's width straight from the program, and to the circuit (and a meter) its pin sits LOW between pulses. It only gets them while its signal is wired to that chip's pin, its GND is joined to the chip's, and the chip is running. Nothing is on its arm, so it never stalls, and it doesn't check the signal's voltage.

## Roadmap

| Piece | Builds | Adds |
| --- | --- | --- |
| 1 | Light an LED | DC solver, junctions, heat; the builder, lessons and the workspace |
| 2 | Switches and buttons: on/off, both (AND), either (OR) | the switch (yours), slide switch, push button |
| 3 | A knob: a voltage divider, then a dimmer | the knob (yours) |
| 4 | Capacitors: charge one, then watch an LED fade as it empties | the capacitor (yours); time steps a part can see |
| 5 | Transistors: switch an LED with a tiny base current, then dim it with the knob | the transistor (yours); controlled currents |
| 6 | An ESP32 runs your program (TypeScript, Arduino's functions), blinks an LED, reads a button and the knob, and drives the transistor | the microcontroller pin (yours) and your program; programs on the same clock, in a worker; floating inputs, pull-ups, the ADC |
| 7 | Motors: spin one, hold it, switch it from a program, meet the kick and catch it with a diode, slow it with PWM | the motor (yours), the diode; small steps after sudden changes; transistor breakdown |
| 8 | Direction: a motor driver runs it both ways, coasts or brakes it, and makes PWM give half speed at half on | the motor driver (its logic yours) |
| 9 | Power: the ESP32 off USB on a battery pack through its regulator; a worn pack, a TT motor starting on it, a brownout, and the fix | the regulator (its regulate() yours), the board's power path and brownout reset, the TT gear motor, AA packs fresh and worn |
| 10 | Steering: a servo turned from a program, centred on its own pulse range, steered by the knob, and held between two limits | the servo (its aim() yours); Arduino's map() and constrain() |
| 11 | The car: built on a chassis, its wheels turned by its servo, driven a metre straight (one motor flipped in code, the servo trimmed), into the wall (its wheels spin; its motors don't stall), and round the cone and back on a program of timed moves | the steering axle (its steer() yours), the chassis, the car's physics, the Drive window |
| 12 | The remote: a second ESP32 with a thumbstick, sending to the car over ESP-NOW, and stopping it when it's out of touch | the thumbstick, ESP-NOW |
| 13 | Your body: a car body you design in a CAD app (Onshape, Tinkercad), imported as an STL, weighed and driven | bodies from STL |

## Claude drives Bench

With the dev server running (`pnpm dev`) and Bench open in a browser, Claude can work it the way you would, one command
a line, through `pnpm bench` (tools/bench.mjs):

```
pnpm bench "new Night light" "board breadboard at 0,0 size 165.1x54.6" "add usbcbreakout into BB1 a27 pin vbus"
pnpm bench -f lamp.bench          a script, one command a line (# starts a comment)
pnpm bench help                   every command
```

Things are named as the board names them: parts by label (`R1`, `USB1`), pins after a dot (`USB1.vbus`), holes after
their board (`BB1 e15`), tracks by number (`PCB1.T2`); distances are millimetres. It opens, makes and lists projects,
opens lessons, adds, moves, turns and deletes parts, wires them, draws circuit boards and tracks, solders, plugs USB-C
cables in, and reads the board back: every part's Inspector, the wires, the checks. A command that can't be done is
refused in plain words and stops the script; each change is one undo step.

You see it happen: a glowing pointer named Claude takes each part from its tile in the Parts window (scrolling to it,
as you would) and puts it down,
draws wires from pin to pin and boards corner to corner, pushes plugs into sockets and dabs solder on joints, with a line
saying what it's doing, and a scan of light over what each step made. "Claude is driving" shows at the top with Stop;
Stop or Esc stops it (what's done stays: undo it). Use Bench meanwhile as you like: it doesn't stop it, and a change you
make is planned around. `--speed instant|fast|normal|slow`.

Only the dev server has this: the channel takes commands only from this machine, never from a web page, and only with
the token the server writes to `.vite/control-<port>.json` when it starts. Nothing of it is in a build.

### Talking to Claude

In the dev server, Claude's brain sits in the bottom-right corner: a slowly turning sphere of neurons, and nothing else
on screen. You talk to it, and it talks back, saying what it's doing while its hand does it on the board. It's white
while it listens (your voice ripples it) and blue while it acts: thinking, working (sparks run through it), speaking.

- **Just talk to it**, as to a person in the room: while Bench's window is the one you're in, what you say is for
  Claude, sent when you pause. "Hey Claude" is welcome, not needed. The first time, tap the brain: Chrome asks for the
  microphone, and its ears and voice are fetched (a ring round the brain fills, and it tells you when it can hear you).
- **Or tap the brain (or the right Ctrl key)**: "Yes?", and it listens; **or hold either** while you talk.
- **"Stop"** (or Esc, or Stop at the top) while it's working stops it: what it's saying, its answer, and the script its
  hand is running. Nothing else does: talk to it while it works (what you say is added to what it's doing), tap it,
  use Bench. Talking over it, or a tap, stops it talking, and it listens.
- **"Stop listening"** and it only hears you when tapped or held (a tap brings it back); **"New conversation"** and it
  starts afresh.

It answers at once ("Sure."), then says what it's doing, and now and then what its hand is doing on the board. A chime
sounds each time something is sent. What it hears goes to an AI that can do anything on this machine, so it only
listens while Bench's window is the one you're in, drops noise and one-word mutters, and drops anything it hears while
it's talking (its own voice). Chrome keeps a page silent until it's clicked or a key typed in it (a modifier key like Ctrl doesn't
count): while it's kept silent, the brain knocks, rings closing in on it, to be tapped. What it heard, did and said is
logged to `.vite/voice-<port>.log`, to see why when it doesn't answer.

It's Claude Code underneath (server/assistant): the `claude` command on this machine, started with no permission
prompts, given a brief about Bench (how to drive it, and that its words are only ever heard), and driving Bench with
`pnpm bench`. One conversation per dev server, kept in `.vite/assistant-<port>.json`, so a reload or restart picks up
where it was. Where it works (and so whose memory it has) is set in `bench.assistant.local.json` at the top of the repo,
which git ignores:

```json
{ "claudeCode": { "cwd": "C:/Users/you/Code", "model": "claude-opus-5-5" } }
```

Hearing and speaking happen in the tab, on the graphics card where there is one (WebGPU): Whisper base.en turns speech
into words, and Kokoro (82M parameters) speaks, through transformers.js and kokoro-js. Both are fetched from Hugging
Face the first time (a ring round the brain fills as they come) and kept by the browser after that; until Kokoro is
ready, the browser's own voice speaks. No sound leaves the tab: only the words you meant for Claude do.

## Layout

```
packages/engine   the simulator (pure TypeScript) and its tests
  src/lesson-*    the stub for the part you write in each lesson
  src/vehicle     a car on its wheels on a floor, the room it drives in, and its wheels' sizes
  src/models      Bench's default for each of those, and what any part's code must provide (contracts.ts)
  src/parts       the parts Bench gives you
  src/code        the loader: part code and programs from text, for the board and the tests alike
apps/web          the bench: React + Vite
  server          the dev server's side: your home folder, read and written; Claude's control channel (control.ts,
                  relay.ts); the assistant you talk to (assistant/: Claude Code, its brief, the conversation)
  src/kinds       one folder per kind of part: its pins, what it reads, its symbol, Inspector rows, Graph and spec
                  sheet; kinds/usb is what every USB-C part shares (the plug, the cable as it's drawn)
  src/sim         the board simulated: the live circuit, the programs, the car (car.ts), and what it all reads
  src/car         a car: what rides on a chassis and where its wheels are (make.ts), and what each part weighs
  src/code        which code each part runs, its trial runs, and the Code window (Monaco, loaded when opened)
  src/projects    projects as folders
  src/files       your home folder, or this browser's storage
  src/builder     the board: its document (board.ts), the edits that take several steps (edits.ts), undo
                  (history.ts), selection, what you're working on (working.ts), editor and shared session, and what's
                  open (seat.ts)
  src/layout      circuit boards at true size: breadboards, perfboards, stripboards, PCBs, a car's chassis, their
                  holes and copper, parts' footprints, mounting, solder, checks
  src/control     Claude's commands: read (parse.ts), found by label (address.ts), done (apply.ts), read back
                  (read.ts), run in the open tab (runner.ts, host.ts), shown by the hand (hand/); dev server only
  src/voice       talking to Claude: its brain (brain.ts), its ears (listener.ts, Whisper in hear.worker.ts) and voice
                  (speaker.ts, Kokoro in speak.worker.ts), and what's sent (wake.ts, voice.ts); dev server only
  src/program     an ESP32's program, run in a worker
  src/components  shared pieces of the page (the camera, cards, menus)
  src/lessons     lessons as data, with checks on the live circuit
  src/home        the main menu, the lesson list, your projects and Settings
  src/heat        the heat map: its colours, its key, and the 2D board's layer
  src/three       parts in 3D (three.js, loaded only when 3D is first chosen): core/ (units, materials, shapes,
                  the model kit), board/ (the whole board: the scene, wires, looks, Focus), shells/ (outsides
                  reused from KiCad and Adafruit), stage/ and focus/ (the Part in 3D window), drive/ (the Drive
                  window: the car in its room), one folder per part
  src/workspace   the windows and the dock that arranges them
docs/3d.md        how the 3D board is built, and what was measured of it
docs/screens      what each state looks like
tools/models      turns a KiCad or Adafruit STEP file into a part's outside (run by hand, never by the build)
tools/probes      checks run in a real browser against a served build
tools/bench.mjs   drives Bench from the command line (`pnpm bench`): Claude's control channel
```

## Licence

Bench's own code, lessons and documents are under the MIT licence: see `LICENSE`.

The 3D models it reuses are not Bench's, and keep their own licences, which are beside the files:

- `apps/web/src/three/shells/kicad` and `tools/models/sources/kicad`: from KiCad's 3D model library, Creative
  Commons Attribution-ShareAlike 4.0 (`LICENSE.md` in each). The second holds KiCad's own STEP files as they
  came; the first, the `.glb` files turned from them, which are shared under the same licence.
- `apps/web/src/three/shells/adafruit` and `tools/models/sources/adafruit`: from Adafruit's CAD parts, MIT
  (`LICENSE` in each): Adafruit's STEP file as it came, and the `.glb` turned from it.

Which file each came from, and what was changed, is in `apps/web/src/three/shells/manifest.json` and
`tools/models/sources.json`, and in Settings on the site.
