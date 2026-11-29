# Sizes for the 3D models, and where each comes from

Read from the makers' own documents on 2026-11-27. Every model's size table quotes from here; a number a source
doesn't print is listed as **not published**, and a model that needs it draws it and says so (docs/3d.md §1).
Ranges are as printed (largest / smallest).

## 9 V battery: Energizer 522
"Energizer 522 – Product Datasheet", Form No. 522GL1019, https://data.energizer.com/pdfs/522.pdf
("Industry Standard Dimensions, mm (inches)")

| Feature | mm |
|---|---|
| Height, base to top of terminals | 48.50 / 46.50 |
| Height, base to top of case | 46.40 maximum |
| Width | 26.50 / 24.50 |
| Thickness | 17.50 / 15.50 |
| Terminals, centre to centre | 12.95 / 12.45 |

"Miniature Snap" terminals: (−) the larger, petal-shaped snap, (+) the round stud; their sizes are not published.
"ANSI 1604A, IEC-6LF22 or 6LR61". Typical weight 45 g. **What is inside (how many cells, what shape) is not
stated on the sheet.**

## AA cell: Energizer E91
"Energizer E91 – Product Datasheet", Form No. E91NA0426, https://data.energizer.com/pdfs/E91NA0426.pdf

| Feature | mm |
|---|---|
| Diameter | 14.50 / 13.70 |
| Height, with the positive nub | 50.50 / 49.50 |
| Positive nub, across | 5.50 maximum |
| Positive nub, above the shoulder | 1.00 minimum |

"ANSI-15A, IEC-LR6". Typical weight 23.0 g. EU sheet (E91EU0823): "Jacket: Plastic Label", "Terminal: Flat Contact".

## TT gear motor: Adafruit 3777
https://www.adafruit.com/product/3777 : "Body Dimensions: 70 x 22 x 18mm", "Gear Ratio: 1:48", "Weight: 30.6g",
"plastic gearbox motors". Its diagram (3777_diagram.jpg): 70.00 long overall, 22.44 high, and across the output
shaft 8.70 + 18.60 + 9.30 = 36.60. No shaft diameter in the text; nothing on what is inside beyond "plastic".

## Servo: TowerPro SG90
Two sources that disagree by fractions of a millimetre:

| Feature | One-page "SG90 9 g Micro Servo" sheet (not TowerPro's own) | TowerPro's page (sg90-7) |
|---|---|---|
| Body, long | 22.2 | B 22.7 |
| Body, wide | 11.8 | D 12.2 |
| Across the mounting tabs | 32.2 | E 32.3 |
| Base to top of the output shaft | 31 (with horn) | A 30.3 |
| Base to top of the case | not given | C 27 |
| Base to the tabs | 16 | F 17 |

TowerPro: "Gear type: POM gear set", "servo wire length: 25 cm", "Weight: 9g".
For comparison, Adafruit's micro servos: 1143 (MG90D, metal gear) "22.8 x 12.2 x 28.5 mm"; 169 (SG92R) "23x11x29 mm".

## Motor: FAULHABER 1516 … SR
"DC-Micromotors, Precious Metal Commutation, Series 1516 ... SR", edition 2026 Jul. 28,
https://www.faulhaber.com/fileadmin/Import/Media/EN_1516_SR_DFF.pdf (the 1516 T … SR drawing)

| Feature | mm |
|---|---|
| Housing, across | ø15 0/−0.052 |
| Front step, across / thick | ø13 / 0.75 |
| Housing rear face to front mounting face | 15.8 ±0.2 |
| Rear end cap, beyond the housing | 1 |
| Pilot boss, across / high | ø6 0/−0.05 / 1 |
| Bearing boss, across / its end from the mounting face | ø3.5 / 2.1 ±0.3 |
| Shaft, across | ø1.5 −0.004/−0.009 |
| Shaft end from the mounting face | 8.1 ±0.3 |
| Mounting holes | 6 × M1.6, 1.4 deep, on a ø10 circle |
| Terminals: wide / long from the housing's rear face / apart | 2 / 4.2 ±0.5 / 10.6 |

Terminal thickness: not published. "Mass 13 g", "Housing material: steel, nickel plated", "Magnet material:
NdFeB", "Shaft bearings: sintered bearings | ball bearings, preloaded".
Inside, from Faulhaber's "Technical Information" (17th edition, 2022,
https://www.faulhaber.com/fileadmin/Import/Media/EN_TECHNICAL_INFORMATION.pdf): "the System FAULHABER coreless (or
ironless) progressive, self-supporting, skew-wound rotor winding is at the heart of every System FAULHABER DC
Motor"; "The term precious metal commutation refers to the materials used in the brushes and commutator which
consist of high performance precious metal alloys"; "No cogging torque". Number of commutator segments: not read.

## Slide switch: E-Switch EG1218
Drawing P040040 rev C, 10/30/07, https://configured-product-images.s3.amazonaws.com/2D/specs/EG1218.pdf

| Feature | mm |
|---|---|
| Body: long / wide / high | 11.60 / 4.00 / 5.40 |
| Actuator ("BLACK ACTUATOR") | 2.00 × 2.00, 2.00 above the body |
| Travel | 2.5 |
| Terminals: pitch / below the body / wide / thick | 2.50 / 4.70 / 0.60 / 0.50 |

General tolerance X.X = ±0.4, X.XX = ±0.25. "CONTACT MATERIAL: Copper Alloy W/Silver Plating", "CIRCUIT: SPDT",
"TIMING: NON SHORTING", pin 2 is common ("2 Com"). The drawing shows the actuator over terminal 1's side, and its
circuit diagram with 2 joined to 1. Housing material: not published; the actuator is "BLACK ACTUATOR".

## Push button: E-Switch TL1105
Series datasheet (2.28.2018), https://configured-product-images.s3.amazonaws.com/Datasheets/TL1105.pdf, and
drawing P010003 rev E (TL1105BF160Q).

| Feature | mm |
|---|---|
| Body | 6.00 square |
| Body, above the seating plane | 3.60 |
| Actuator, across | ø3.50 |
| Actuator top above the seating plane | 4.3 (plain), 5.0 (A), 9.5 (B), 7.0 (F)… |
| Terminals: below the seating plane / wide / thick | 3.50 / 0.70 / 0.30 |
| Terminal span / board layout | 6.50 ± 0.2 TYP. at the feet / 6.50 × 4.50, ø1.00 holes |
| Across the legs where they bow out | 7.90 ± 0.3 (below the body; “1.80 TYP.” beside it, read as how far below) |
| Travel | 0.25 +0.20/−0.10 |

Actuator ("L" dimension): "(None) = 4.3mm", A = 5.0 mm, B = 9.5 mm… (How to order). Its schematic joins terminals
1 and 2 (6.50 apart) and terminals 3 and 4; the switch is between the two pairs. KiCad's SW_PUSH_6mm_H4.3mm fits the
body, cover and cap; its legs bow out to 7.17 mm, above the board, so Bench builds the legs.
"Housing: Nylon or PBT", "Actuator: Nylon, Acetal or PBT", "Cover: Polyester", "Contacts: Gold or silver plated",
"Terminals: Silver plated brass", "Reliable dome contact technology" (the dome's metal: not published). The pins
6.50 apart are joined inside.

## LED: Kingbright WP7113ID
Spec DSAF0012, V.14A, 01/08/2026, https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf

| Feature | mm |
|---|---|
| Lens, across | ø5 |
| Flange, across / thick | ø5.9 / 1 |
| Dome tip to the back of the flange | 8.6 |
| Lead spacing | 2.54 |
| Long lead, from the flange | 27 minimum |
| The lead marked "Cathode" is shorter by | 1.5 ±1 |
| Lead, square | 0.5 +0.25/−0.1 |

Tolerance ±0.25 unless noted. "Gallium Arsenide Phosphide on Gallium Phosphide Orange Light Emitting Diode";
"Lens Type: Red Diffused".

## Resistor: Yageo CFR-25 (¼ W carbon film)
"CARBON FILM RESISTORS, General Purpose, CFR Series", product specification September 27, 2023 V.2 (SparkFun's
copy: https://cdn.sparkfun.com/assets/a/9/3/0/e/yageo-cfr_datasheet.pdf)

| Feature | mm |
|---|---|
| Body, long (L) | 6.3 ±0.5 |
| Body, across (D) | 2.4 ±0.2 |
| Each lead, long (H) | 28 ±2.0 |
| Lead, across (d) | 0.55 ±0.05 |

How it's made, from a two-page CFR sheet hosted by Farnell (https://www.farnell.com/datasheets/3046079.pdf; the
maker's name isn't in its text, so a weaker source): "manufactured by coating a homogeneous film of pure carbon on
high grade ceramic rods. After a helical groove has been cut in the resistive layer, tinned connecting leads of
electrolytic copper are welded to the end-caps. The resistors are coated with layers of tan color lacquer."

## Diode: Vishay 1N4007 (DO-41)
Document 88503, revision 29-Apr-2020, https://www.vishay.com/docs/88503/1n4001.pdf

| Feature | mm |
|---|---|
| Body, long | 5.2 / 4.1 |
| Body, across | 2.7 / 2.0 |
| Lead, across | 0.86 / 0.71 |
| Each lead, long | 25.4 minimum |

"Case: DO-41 (DO-204AL), molded epoxy body"; "Terminals: matte tin plated leads"; "Polarity: color band denotes
cathode end".

## Motor driver: Toshiba TB6612FNG, and the boards it comes on
Datasheet, package "SSOP24-P-300-0.65A": body 7.8 ±0.2 long (8.3 max) × 5.6 ±0.2 wide; 7.6 ±0.3 over the leads;
1.6 high at most; lead pitch 0.65; "Weight: 0.14 g (typ.)".

| Board | Size | Headers | Licence |
|---|---|---|---|
| SparkFun ROB-14451 | 20.32 × 20.32 mm | two rows of 8, 15.24 apart, 2.54 pitch | CC BY-SA 4.0 |
| Pololu 713 | 15.2 × 20.3 mm, board 1.02 thick | two rows of 8, 12.70 apart, 2.54 pitch | none stated |
| Adafruit 2448 | 19.05 × 26.67 mm | a row of 10 and a row of 6, 15.24 apart | CC BY-SA 3.0 |

SparkFun's rows, top to bottom (top view): VM, VCC, GND, A01, A02, B02, B01, GND | PWMA, AIN2, AIN1, STBY, BIN1,
BIN2, PWMB, GND. Pololu's (bottom view): PWMA, AIN2, AIN1, STBY, BIN1, BIN2, PWMB, GND | GND, VCC, AO1, AO2, BO2,
BO1, VMOT, GND.

## USB Micro-B plug
"Universal Serial Bus Micro-USB Cables and Connectors Specification, Revision 1.01" (usb.org): plug shell 6.85 wide
× 1.8 high (figure 4-7); plug tip at least 5.4 beyond the overmould (figure 4-8); overmould at most 10.6 wide ×
8.5 thick (figure 4-5). A USB cable's power wires are red (VBUS) and black (ground): USB 2.0 specification, table 6-1.
Adafruit's model of a Micro-B cable (CAD Parts 592) is one solid 10.8 wide at its overmould: not reused.

## Wires
A jumper wire in 3D is 1.47 mm across its insulation. The simulator's jumper is 22 AWG solid copper (engine:
`JUMPER`, its core from ASTM B258), and solid 22 AWG hook-up wire to UL 1007 is printed as 0.058 inch outside
diameter, with 0.015 inch of PVC: Remington Industries' UL1007 hook-up wire data sheet
(https://www.remingtonindustries.com/content/UL1007%20Hook%20Up%20Wire%20Data%20Sheet.pdf), and the same 0.058 inch
on Allied Wire & Cable's listing for the solid tinned 22 AWG (https://www.awcwire.com/product/07-22-1t). Read from
search results on 2026-11-28, not from the PDFs themselves; 0.058 inch is 1.47 mm. It was drawn at 1.6 mm, a guess,
until then. [printed]

Through x-ray a wire is drawn as only the copper in it, 0.644 mm across: 22 AWG by ASTM B258 (0.127 mm ×
92^(14/39)), worked out from the gauge of the engine's own jumper, the same number its resistance comes from.
It's drawn in a plain grey: an X-ray has no colour in it. [worked out; the grey is drawn]

The ready-made breadboard leads with moulded pins are thinner wire: Pololu's are 26 AWG stranded
(https://www.pololu.com/category/68/male-male-premium-jumper-wires). No maker's figure for their outside diameter
was found, and Bench doesn't model them: its jumper is the 22 AWG one, in resistance and in size. Current's dots are
drawn a quarter wider than the wire, to be seen. [drawn]

## What's inside each part
A datasheet draws a part's outside. So nearly every size inside a part is `drawn`: an illustration, fitted inside the
printed outside, in each model's sizes file under `INSIDE`. What each one rests on, and what is only a drawing:

| Part | What's drawn inside | Printed somewhere | Only a drawing |
|---|---|---|---|
| Resistor | ceramic rod, carbon film with its groove, two end caps | "a homogeneous film of pure carbon on high grade ceramic rods", "a helical groove", leads "welded to the end-caps" (the carbon film sheet hosted by Farnell); a tighter spiral gives a higher resistance (eepower.com's resistor guide, "Carbon film resistor", read from search results on 2026-11-28) | every size; the caps' metal; the groove has the same six turns for every value |
| LED | anvil with its cup, post, chip, bond wire | the names and the layout (Wikipedia, "Light-emitting diode", its drawing of a 5 mm LED, read from search results on 2026-11-28); Kingbright's own package drawing shows the outside only (looked at); the chip's material, "Gallium Arsenide Phosphide on Gallium Phosphide" (Kingbright) | every size; that the anvil is the cathode's lead (usual, not universal, and Kingbright doesn't say); the chip's colour |
| Diode | silicon in two layers, between the two leads' heads | "molded epoxy body" (Vishay). P-type is on the anode's side by what the words mean | how the silicon is held (no maker's drawing of the inside was found); every size; the layers' colours |
| Push button | a strip through the body joining each pair of legs, a dome, a pad under its middle, the cap's stem | "Reliable dome contact technology", the schematic joining each pair, 0.25 mm of travel (E-Switch) | everything else: which pair the dome's rim rests on, every size, the dome's metal |
| Slide switch | a bridge carried by the slider, resting on two terminals | the circuit, "NON SHORTING", the contacts' silver-plated copper alloy (E-Switch) | the bridge itself and how the slider carries it |
| 9 V battery | six round cells and their straps | that a 9 V is six 1.5 V cells; most alkaline ones hold six round LR61 cells, some a flat stack (Wikipedia, "Nine-volt battery") | which kind the 522 holds isn't printed; every size |
| AA cell | cathode ring, anode, current collector | the parts and their order (Energizer's "Alkaline Cylindrical Cross Section", which calls itself a general representation); "electrolytic manganese dioxide and carbon", "a gelled mixture of zinc powder and electrolyte" (Energizer's alkaline handbook, read from search results on 2026-11-28) | every size; the collector's metal; the separator is left out as too thin to draw |
| Faulhaber motor | magnet, coil, commutator, brushes | the layout: a coil that turns round a magnet that doesn't (faulhaber.com, DC motors) | every size |
| TT gear motor | three steps of gears with a crown gear first; a rotor of three poles; two magnets | "Gear Ratio: 1:48" (Adafruit) | everything else. The teeth (8 to 24, then 10 to 40 twice) are chosen to multiply to 48, so each gear turns at the right speed; none is a real TT gear's size |
| Servo | motor, four steps of gears on two shafts, a potentiometer under the output shaft, a board | "Gear type: POM gear set" (TowerPro); the layout follows published teardowns of SG90s (read from search results on 2026-11-28) | every size and every tooth. The gears drawn give about 59 turns of the motor for one of the arm: the drawing's number, not TowerPro's |
| USB plug | five contacts; the copper of the two power wires | contacts numbered 1 VBUS, 2 D−, 3 D+, 4 ID, 5 GND (the Micro-USB specification); 28 AWG copper is 0.32 mm across (ASTM B258) | where the contacts sit, their size and spacing (0.6 mm here, to line the outer two up with the wires), which side contact 1 is on |
| Motor driver | the chip's silicon on its pad, 24 bond wires | 24 leads (Toshiba) | every size; one straight wire to each lead |

Two finishes were added for these, both illustrations and marked as stand-ins: `zincGel` (an AA cell's anode) and
`ledChip` (an LED's chip).

The knob, the capacitor, the transistor and the ESP32 board aren't in this table: their insides were drawn with
their models, before x-ray, and what each rests on is in its own sizes file (`knob3d.ts`, `cap3d.ts`, `to92.ts`,
`devkitc.ts`, under `INSIDE`) and on each piece's card. Nothing about them was redrawn for x-ray: the pieces their
outsides cover were only marked as inside (docs/3d.md §11).

## Reused models that were measured and turned down
Recorded with their reasons in `tools/models/sources.json` (`rejected`). Adafruit 1321 (9 V battery): terminals 14.4
apart. Adafruit 770 (2 × AA holder): a closed box with a switch, 68 × 49 × 19. Adafruit 830 (4 × AA holder): the
same, 64.6 × 70 × 22.3. Adafruit 1143 (micro servo): body 22.6 × 12.0, but 31.3 across its tabs (the SG90: 32.3 and
32.2). Adafruit 592 (Micro-B cable): above.

## The heat map's colours
Bench's own (`apps/web/src/heat/palette.ts`), not a copy of any published colour map or camera maker's palette, so
there is nothing to license or credit. A thermal camera's rainbow: seven stops, evenly spaced along the scale (which
goes by the number of zeros, 1 mW to 10 W, so each stop is about 4.6 times the one before).

| At | Colour |
|---|---|
| 1 mW | `#3db4ff` light blue |
| 4.6 mW | `#12dfd0` cyan |
| 22 mW | `#25d552` green |
| 100 mW | `#f4e61e` yellow |
| 460 mW | `#ff8f1f` orange |
| 2.2 W | `#f2281f` red |
| 10 W | `#ff52c9` pink |

Between stops the colour is mixed in OKLab, and the scale is drawn in 24 steps. [vendor: OKLab, Björn Ottosson,
https://bottosson.github.io/posts/oklab/] Round the scale: the table `#1c2cb4` (blue), cold `#141a78` (a dark
navy: a model giving off less than a milliwatt), `#070936` for the darkest a cold model's sides go, and `#6650e8`
(violet) for something thin and cold: a wire in 3D, a symbol's lines in 2D. In lightness the first three are in
order: cold (OKLab L 0.30) is darker than the table (0.40), which is darker than every step of the scale (0.62 and
up). A cold line is the exception, lighter than the table (0.55): as dark as a cold model it read as black, and a
board is mostly wires. While heat is on,
the board's quieter words are lightened to `#dcdce4` and `#b4b6cc` so they still read on the table.

What was measured of it [ours: `heat/palette.test.ts`]: the hues run one way, 229° down to -17° in OKLab, less than
once round; neighbouring steps are 0.037 to 0.053 apart in OKLab (about 0.02 is the least the eye is sure of), the
blues and greens included; cold is 0.46 or more from every step; every step is 0.38 or more from the table. The
board's words are 9.3 to 1 on the table, its quieter ones 7.4 and 5.1 to 1 as lightened (3.1 to 1 as they come).
A cold model's top is only 1.4 to 1 against the table (its sides more, down to 1.9 to 1) and a cold line 1.9 to 1,
0.28 or more from every step of the scale. A cold part has only to be seen, and that is where the table's blue,
cold's navy and the wires' violet were all chosen by eye.

What it gives up, on purpose: it is read by hue, not by brightness (yellow is the brightest thing on it, and it is
the middle of the scale), and red and green can't be told apart by everyone. Against the table a red part is not
much brighter than the table itself (2.5 to 1): what sets it off is its colour. It was chosen for looking like a
thermal camera's picture. The key makes up for it: it's always shown with the map, with names and watts in words.
Earlier passes used a single run from violet to pale yellow with evenly rising brightness; then this rainbow on a
navy table (`#0f1470`) with violet for cold; then on a bright one (`#2438e0`), which was too blue; and once with
cold and the wires darkened along with the table, which wasn't wanted (the wires had gone near-black). The plan had
named matplotlib's "inferno" (CC0) before those. None of them is used.
