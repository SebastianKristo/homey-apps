// Skjold – alarmpanel for Hjemmealarm
// Seeed XIAO ESP32C6 (Zigbee), 1.54" e-papir, 12 talltaster + 3 modustaster, PN532 RFID, LiPo + USB-C.
//
// Alle mål i mm. Modellen er tegnet med fronten opp (+Z = ut fra veggen, z = 0 er veggen).
// Velg del med -D 'part="front"' osv. STL-ene er snudd riktig for printing.
//
// Deler som printes:
//   front     – frontskallet (lys farge)
//   insert    – det mørke sidefeltet med skjermvindu, LED og RFID-emblem (mørk farge)
//   carrier   – bærer bak hullkortet: batteri, XIAO og TCA8418 (valgfri farge)
//   lid       – bakplate med nøkkelhull for veggskruer og sabotasjebryter
//   keys      – 12 talltaster
//   modekeys  – 3 modustaster (Av / Hjemme / Borte)
// Fargeinnlegg for flerfargeprinter (samme posisjon som delen de hører til):
//   keys_text, modekeys_text – tall, tekst og ikoner på tastene
//   front_logo               – SKJOLD-logoen i fronten
//   insert_nfc               – skjold- og NFC-emblemet over RFID-leseren
// Visning: assembly | exploded | inside
// 2D: template – 1:1 plasseringsmal for bryterne på hullkortet (eksporter som SVG og skriv ut i 100 %)

part = "assembly";

// Font: Inter ExtraBold (SIL Open Font License, se fonts/OFL.txt). Filen ligger i prosjektet.
use <fonts/Inter-ExtraBold.otf>
FONT = "Inter:style=ExtraBold";

// Skjerm: "tft18"  = 1.8" ST7735S farge-TFT 128 × 160 (SPI, bakgrunnslys, panelet blir 170 mm bredt)
//         "epd154" = Waveshare 1.54" e-papir 200 × 200 (viser bildet uten strøm, 160 mm bredt)
screen = "tft18";
TFT = screen == "tft18";

/* ---------- Ytre mål ---------- */
W     = TFT ? 170 : 160;   // bredde
X_OFF = (W - 160) / 2;    // skallet blir bredere mot høyre, tastene står stille
H     = 96;     // høyde
R     = 14;     // hjørneradius
D     = 23;     // dybde fra vegg til front (taster stikker 1.2 mm ut i tillegg)
FACE  = 2.0;    // frontplate
WALL  = 2.2;    // sidevegger
FIT   = 0.25;   // klaring for deler som skal passe inni hverandre
LID_T = 2.0;    // bakplate

zf = D - FACE;  // innsiden av frontplata
INLAY = 0.6;    // dybde på tekst, logo og emblem (3 lag à 0,2 mm, så fargen kan printes i egne lag)

/* ---------- Hullkort (standard 7 × 9 cm, brukes uten å kappes) ---------- */
board   = [90, 70];
board_t = 1.6;
board_c = [-27, -5];        // senter av kortet

/* ---------- Taster ---------- */
// Bryter: 6 × 6 mm taktil bryter, 4.3 mm høy. Pinnene går i hull 3 × 2 rutenett-steg fra hverandre.
// Alle tasteavstander er hele multipler av 2.54 mm slik at bryterne treffer hullene.
SW_H       = 4.3;
CAP_PROUD  = 1.2;           // hvor langt tastene stikker ut
CAP_FLANGE = 1.0;
CAP_LIP    = 1.1;           // flensen holder tasten bak frontplata (0.85 mm overlapp)
CLR        = 0.25;
NUB        = 0.5;           // tapp under tasten
NUB_GAP    = 0.15;          // luft mellom tapp og bryter (en taktil bryter har bare ~0.25 mm vandring)

num_key    = [14, 12];       // 1 mm luft mellom flensene til nabotastene
num_pitch  = [17.78, 15.24]; // 7 og 6 hull
num_x0     = -31.98;         // første kolonne, relativt til kortets senter
mode_key   = [20, 17];
mode_dx    = 25.4;           // 10 hull fra tredje tallkolonne
mode_pitch = 20.32;          // 8 hull
num_txt    = ["1","2","3","4","5","6","7","8","9","X","0","✓"];
mode_txt   = ["AV", "HJEMME", "BORTE"];

board_front = zf - CAP_FLANGE - NUB - NUB_GAP - SW_H;
board_back  = board_front - board_t;

/* ---------- Mørkt sidefelt (innfelt del) ---------- */
ins_c  = [50 + X_OFF, 0];
ins    = [52 + 2*X_OFF, 88];
ins_r  = 10;
LEDGE  = 1.5;               // kanten innsatsen hviler på

// Skjermmodul. Mål din modul og juster disp_mod og disp_off ved behov.
//   1.8" ST7735S: kort ca. 56 × 35, aktivt område 35.04 × 28.03 (liggende)
//   Waveshare 1.54" e-Paper Module (V2): 48 × 33, aktivt område 27.6 × 27.6
disp_c   = TFT ? [ins_c[0], 22.5] : [50, 24];
disp_mod = TFT ? [56, 35] : [48, 33];
disp_act = TFT ? [35.04, 28.03] : [27.6, 27.6];
disp_win = TFT ? [36, 29] : [29, 29];
disp_off = [0, 0];          // flytt vinduet hvis det aktive området ikke er midt på modulen

// PN532 NFC-modul («rød», 42.7 × 40.4) rett bak emblemet
rfid_c     = TFT ? [ins_c[0], -19.5] : [50, -17];
rfid_mod   = [43.4, 41.2];
rfid_floor = 1.2;           // plast foran antennen

// 3 mm status-LED: mellom skjerm og RFID (e-papir), eller ved summeren (TFT, der er det ikke plass i feltet)
led_c = TFT ? [6, 38] : [50, 5.5];
LED_IN_INSERT = !TFT;

/* ---------- Bærer, batteri og elektronikk ---------- */
carrier_t      = 1.6;
carrier_front  = board_back - 2.45;    // plass til loddepunkter og ledninger bak hullkortet
carrier_back   = carrier_front - carrier_t;
carrier_box    = [[-77.6, -45.4], [25, 40]];
carrier_screws = [[-75, 36], [-75.2, -40], [21.5, 36], [21.5, -43]];   // M2.5 × 6 inn i skallet

bat    = [50, 34, 6.2];     // LiPo 603450 (6 × 34 × 50), ca. 1000–1200 mAh
bat_c  = [-45, 5];
xiao   = [17.8, 21.5];
xiao_c = [5, -45.0 + 21.5/2];   // USB-C peker ned mot bunnen
tca    = [26, 18];          // TCA8418-utbrudd (tastaturkontroller, I2C)
tca_c  = [-35, -25];

/* ---------- Bakplate ---------- */
lid_screws = [[-75.5, 10], [73.5 + 2*X_OFF, 39.5], [73.5 + 2*X_OFF, -39.5], [-45, -43.5]];  // M2.5 × 8 senkehode
lid_boss_h = carrier_back - 0.6 - LID_T;
keyholes   = [[-45 + X_OFF, 30], [45 + X_OFF, 30]];   // 90 mm mellom veggskruene
tamper_c   = [-10, 22];

buzz_c = [-8, 38];          // 12 mm aktiv summer

$fn = 48;

/* ---------- Hjelpefunksjoner ---------- */
module rr(sz, r) { offset(r) square([sz[0] - 2*r, sz[1] - 2*r], center=true); }
module outline() { translate([X_OFF, 0]) rr([W, H], R); }

function num_pos(i) = board_c + [num_x0 + (i % 3)*num_pitch[0], 1.5*num_pitch[1] - floor(i/3)*num_pitch[1]];
function mode_pos(i) = board_c + [num_x0 + 2*num_pitch[0] + mode_dx, mode_pitch - i*mode_pitch];
// Puter foran og bak kortkanten som klemmer hullkortet fast (ingen hull i kortet nødvendig)
function board_pads() = [for (x = [-43, 0, 43]) for (y = [-33.5, 33.5]) board_c + [x, y]];

function bez(p0, p1, p2, p3, t) = pow(1-t,3)*p0 + 3*pow(1-t,2)*t*p1 + 3*(1-t)*pow(t,2)*p2 + pow(t,3)*p3;

// Skjoldform, w × h, sentrert: myk bue på toppen, avrundede hjørner og spiss nederst
module shield(w, h) {
  top  = [for (t = [0:0.05:1.0001]) [-w/2 + w*t, h/2 - h*0.055*sin(180*t)]];
  side = [for (t = [0:0.1:1.0001]) bez([w/2, h*0.16], [w/2, -h*0.18], [w*0.3, -h*0.38], [0, -h/2], t)];
  r = min(w, h) * 0.04;
  offset(r=r) offset(delta=-r) polygon(concat(
    top,
    side,
    [for (i = [len(side) - 2:-1:0]) [-side[i][0], side[i][1]]]
  ));
}
module shield_ring(w, h, t) { difference() { shield(w, h); offset(-t) shield(w, h); } }

module nfc_waves(s=1) {
  scale(s) {
    for (i = [0:2]) {
      r = 4 + i*3.6;
      intersection() {
        difference() { circle(r); circle(r - 1.3); }
        polygon([[0, 0], [r*2, r*1.4], [r*2, -r*1.4]]);
      }
    }
    circle(1.5);
  }
}

module house(s) {
  scale(s) {
    polygon([[-3, 0.4], [0, 3.2], [3, 0.4]]);
    translate([-2.1, -2.6]) difference() { square([4.2, 3.2]); translate([1.5, 0]) square([1.2, 1.9]); }
  }
}

module lock(s) {
  scale(s) {
    translate([-2.6, -2.8]) square([5.2, 3.8]);
    translate([0, 1]) difference() { circle(2); circle(1.1); translate([-3, -3]) square([6, 3]); }
    translate([-2, 0.6]) square([0.9, 0.6]);
    translate([1.1, 0.6]) square([0.9, 0.6]);
  }
}

/* ---------- Ikon på modustastene ---------- */
module mode_icon(i) {
  if (i == 0) shield_ring(7, 8.4, 0.9);                                         // Av: tomt skjold
  if (i == 1) { shield_ring(7, 8.4, 0.9); translate([0, 0.4]) house(0.62); }      // Hjemme
  if (i == 2) difference() { shield(7, 8.4); translate([0, 0.3]) lock(0.55); }    // Borte: fylt skjold med lås
}

/* ---------- Fargede detaljer (2D) ---------- */
module logo2d() {
  translate([-71, buzz_c[1]]) text("SKJOLD", size=6.5, font=FONT, halign="left", valign="center", spacing=1.18);
}
// Emblemet i innsatsens koordinater (origo = midt i innsatsen)
module emblem2d() {
  translate(rfid_c - ins_c) {
    // Dobbel kontur
    shield_ring(31, 36, 1.4);
    difference() { offset(-2.6) shield(31, 36); offset(-3.5) shield(31, 36); }
    // NFC-symbol: prikk og tre buer
    translate([-3.2, 2.5]) nfc_waves(1.12);
    // Tekst under skjoldet
    translate([0, -21.6]) text("HOLD BRIKKEN HER", size=2.5, font=FONT, halign="center", valign="center", spacing=1.08);
  }
}
module front_logo()  { translate([0, 0, D - INLAY]) linear_extrude(INLAY) logo2d(); }
module insert_nfc()  { translate([0, 0, FACE - INLAY]) linear_extrude(INLAY) emblem2d(); }

/* ---------- Frontskall ---------- */
module front() {
  difference() {
    union() {
      difference() {
        linear_extrude(D) outline();
        translate([0, 0, -1]) linear_extrude(zf + 1) offset(-WALL) outline();
      }
      // Kant som innsatsen hviler på
      translate([ins_c[0], ins_c[1], zf - LEDGE]) linear_extrude(LEDGE)
        difference() { rr(ins + [2, 2], ins_r + 1); rr(ins - [2*LEDGE, 2*LEDGE], ins_r - LEDGE); }
      // Skruetårn for bæreren
      for (p = carrier_screws) translate([p[0], p[1], carrier_front]) cylinder(d=6, h=zf - carrier_front + 0.01);
      // Puter som holder hullkortet
      for (p = board_pads()) translate([p[0], p[1], board_front]) linear_extrude(zf - board_front + 0.01) square(3.2, center=true);
      // Skruetårn for bakplata
      for (p = lid_screws) translate([p[0], p[1], LID_T]) cylinder(d=6, h=lid_boss_h);
      // Holder for summeren
      translate([buzz_c[0], buzz_c[1], zf - 3]) difference() { cylinder(d=15, h=3.01); translate([0, 0, -1]) cylinder(d=12.3, h=5); }
    }
    // Åpning for innsatsen
    translate([ins_c[0], ins_c[1], zf - 0.01]) linear_extrude(FACE + 1) rr(ins, ins_r);
    // Taster
    for (i = [0:11]) { p = num_pos(i); translate([p[0], p[1], zf - 1]) linear_extrude(FACE + 2) rr(num_key + [2*CLR, 2*CLR], 2); }
    for (i = [0:2])  { p = mode_pos(i); translate([p[0], p[1], zf - 1]) linear_extrude(FACE + 2) rr(mode_key + [2*CLR, 2*CLR], 2.5); }
    // Navn
    translate([0, 0, D - INLAY]) linear_extrude(1) logo2d();
    // LED (når den ikke sitter i innsatsen)
    if (!LED_IN_INSERT) translate([led_c[0], led_c[1], zf - 1]) cylinder(d=3.1, h=FACE + 2);
    // Summer-rist
    for (a = [0:60:359]) translate([buzz_c[0] + 3.2*cos(a), buzz_c[1] + 3.2*sin(a), zf - 1]) cylinder(d=1.6, h=FACE + 2);
    translate([buzz_c[0], buzz_c[1], zf - 1]) cylinder(d=1.6, h=FACE + 2);
    // USB-C i bunnen (stort nok til at pluggens gummihus går inn i veggen)
    translate([xiao_c[0], -H/2 + WALL/2, carrier_back - 1.0 - 1.6]) rotate([90, 0, 0])
      linear_extrude(WALL + 2, center=true) rr([12.4, 6.6], 3);
    // Skruehull i tårnene
    for (p = carrier_screws) translate([p[0], p[1], carrier_front - 1]) cylinder(d=2.1, h=7);
    for (p = lid_screws) translate([p[0], p[1], LID_T - 1]) cylinder(d=2.1, h=lid_boss_h);
  }
}

/* ---------- Mørk innsats ---------- */
module insert() {
  e  = ins - [2*FIT, 2*FIT];
  dc = disp_c - ins_c;
  rc = rfid_c - ins_c;
  lc = led_c - ins_c;
  difference() {
    union() {
      linear_extrude(FACE) rr(e, ins_r - FIT);
      // Skinner som holder skjermmodulen (topp og bunn)
      for (s = [-1, 1]) translate([dc[0], dc[1] + s*(disp_mod[1]/2 + 0.75), -2]) linear_extrude(2.01) square([30, 1.5], center=true);
      // Ramme rundt RFID-modulen (åpen på sidene for ledninger)
      translate([rc[0], rc[1], -1.5]) linear_extrude(1.51)
        difference() {
          rr(rfid_mod + [2.6, 2.6], 1);
          rr(rfid_mod + [0.4, 0.4], 0.5);
          for (s = [-1, 1]) translate([s*20, 0]) square([10, 24], center=true);
        }
    }
    // Skjermvindu
    translate([dc[0] + disp_off[0], dc[1] + disp_off[1], -1]) linear_extrude(FACE + 2) rr(disp_win, 1.5);
    // Tynnere materiale foran antennen
    translate([rc[0], rc[1], -2]) linear_extrude(2 + FACE - rfid_floor) rr(rfid_mod + [0.4, 0.4], 0.5);
    // Gravert emblem: skjold med NFC-bølger
    translate([0, 0, FACE - INLAY]) linear_extrude(1) emblem2d();
    // LED
    if (LED_IN_INSERT) translate([lc[0], lc[1], -1]) cylinder(d=3.1, h=FACE + 2);
  }
}

/* ---------- Bærer ---------- */
module carrier2d() {
  difference() {
    intersection() {
      translate(carrier_box[0]) square(carrier_box[1] - carrier_box[0]);
      offset(-WALL - 0.4) outline();
    }
    for (p = carrier_screws) translate(p) circle(d=2.8);
    // Kabelhull mellom kortet og elektronikken
    translate([5, -18]) rr([22, 7], 2);
    translate([-62, -24]) rr([14, 7], 2);
  }
}

module carrier() {
  // Tegnet i monteringsposisjon (z = carrier_back .. board_back). Printes med baksiden ned, uten støtte.
  translate([0, 0, carrier_back]) difference() {
    union() {
      linear_extrude(carrier_t) carrier2d();
      // Puter mot baksiden av hullkortet
      for (p = board_pads()) translate([p[0], p[1], carrier_t - 0.01]) linear_extrude(board_back - carrier_front + 0.01) square(3.2, center=true);
    }
    // Graverte omriss på baksiden: batteri, XIAO og TCA8418 festes med dobbeltsidig teip
    translate([0, 0, -0.01]) linear_extrude(0.4) {
      translate(bat_c) stroke(0.6) rr([bat[0] + 0.6, bat[1] + 0.6], 2);
      translate(xiao_c) stroke(0.6) rr(xiao + [0.4, 0.4], 1);
      translate(tca_c) stroke(0.6) rr(tca + [0.4, 0.4], 1.5);
    }
  }
}

/* ---------- Bakplate ---------- */
module lid() {
  difference() {
    union() {
      linear_extrude(LID_T) offset(-WALL - FIT) outline();
      // Lommer for skruehodene i nøkkelhullene
      for (p = keyholes) translate([p[0], p[1] + 3.5, LID_T - 0.01]) linear_extrude(3.5) rr([14, 22], 3);
      // Holder for sabotasjebryteren (6 × 6 bryter med lang stamme ut mot veggen)
      translate([tamper_c[0], tamper_c[1], LID_T - 0.01]) linear_extrude(2) difference() { square(9, center=true); square(6.4, center=true); }
    }
    // Nøkkelhull
    for (p = keyholes) translate([p[0], p[1], 0]) {
      translate([0, 0, -1]) cylinder(d=9, h=LID_T + 2);                               // stort hull for skruehodet
      translate([0, 0, -1]) hull() { cylinder(d=4.4, h=LID_T + 2); translate([0, 7, 0]) cylinder(d=4.4, h=LID_T + 2); }
      translate([0, 0, LID_T - 0.02]) hull() { cylinder(d=9, h=2.5); translate([0, 7, 0]) cylinder(d=9, h=2.5); }
    }
    // Senkede skruehull
    for (p = lid_screws) translate([p[0], p[1], -0.01]) { cylinder(d=2.8, h=LID_T + 1); cylinder(d1=5.4, d2=2.8, h=1.4); }
    // Hull for stammen på sabotasjebryteren
    translate([tamper_c[0], tamper_c[1], -1]) cylinder(d=4.2, h=LID_T + 2);
    // Navn på baksiden
    translate([X_OFF, -20, -0.01]) mirror([1, 0, 0]) linear_extrude(0.4)
      text("SKJOLD", size=8, font=FONT, halign="center", valign="center");
  }
}

/* ---------- Taster ---------- */
module keycap(sz, r=2) {
  h = FACE + CAP_PROUD;
  union() {
    linear_extrude(h) rr(sz, r);
    translate([0, 0, -CAP_FLANGE]) linear_extrude(CAP_FLANGE) rr(sz + [2*CAP_LIP, 2*CAP_LIP], r + 1);
    translate([0, 0, -CAP_FLANGE - NUB]) cylinder(d=3.5, h=NUB + 0.01);
  }
}

module num_label2d(i) {
  text(num_txt[i], size=num_txt[i] == "✓" ? 8 : 7.4, font=FONT, halign="center", valign="center");
}
module mode_label2d(i) {
  translate([0, 2.8]) mode_icon(i);
  translate([0, -5]) text(mode_txt[i], size=len(mode_txt[i]) > 4 ? 2.9 : 3.2, font=FONT, halign="center", valign="center");
}
// text=false: selve tasten med spor. text=true: fargeinnlegget som fyller sporet.
module label_cap(sz, r, text) {
  h = FACE + CAP_PROUD;
  if (text) translate([0, 0, h - INLAY]) linear_extrude(INLAY) children();
  else difference() { keycap(sz, r); translate([0, 0, h - INLAY]) linear_extrude(1) children(); }
}
module num_cap(i, text=false)  { label_cap(num_key, 2, text) num_label2d(i); }
module mode_cap(i, text=false) { label_cap(mode_key, 2.5, text) mode_label2d(i); }

module keys_print(text=false) {
  for (i = [0:11]) translate([(i % 3)*(num_key[0] + 2*CAP_LIP + 3), -floor(i/3)*(num_key[1] + 2*CAP_LIP + 3), 0]) num_cap(i, text);
}
module modekeys_print(text=false) {
  for (i = [0:2]) translate([i*(mode_key[0] + 2*CAP_LIP + 3), 0, 0]) mode_cap(i, text);
}

module keys_in_place(text=false) {
  for (i = [0:11]) { p = num_pos(i); translate([p[0], p[1], zf]) num_cap(i, text); }
  for (i = [0:2])  { p = mode_pos(i); translate([p[0], p[1], zf]) mode_cap(i, text); }
}

// Farger i visningene (velg det samme i sliceren)
C_FRONT = "#f4f5f7"; C_INSERT = "#2b2f33"; C_KEYS = "#ffffff"; C_TEXT = "#37474f"; C_NFC = "#fbc02d"; C_LOGO = C_NFC;
module colored_front(e=0) {
  translate([0, 0, e]) { color(C_FRONT) front(); color(C_LOGO) front_logo(); }
}
module colored_insert(e=0) {
  translate([ins_c[0], ins_c[1], zf + e]) { color(C_INSERT) insert(); color(C_NFC) insert_nfc(); }
}
module colored_keys(e=0) {
  translate([0, 0, e]) { color(C_KEYS) keys_in_place(); color(C_TEXT) keys_in_place(true); }
}

/* ---------- Elektronikk (bare for visning) ---------- */
module board_parts(e=0) {
  translate([0, 0, e]) {
    color("#3a7d44") translate([board_c[0], board_c[1], board_back]) linear_extrude(board_t) square(board, center=true);
    color("#222") for (i = [0:11]) { p = num_pos(i); translate([p[0], p[1], board_front]) linear_extrude(SW_H) square(6, center=true); }
    color("#222") for (i = [0:2])  { p = mode_pos(i); translate([p[0], p[1], board_front]) linear_extrude(SW_H) square(6, center=true); }
  }
}

module carrier_parts(e=0) {
  translate([0, 0, e]) {
    color("#8d99a6") carrier();
    color("#455a64") translate([bat_c[0], bat_c[1], carrier_back - 0.2 - bat[2]]) linear_extrude(bat[2]) rr([bat[0], bat[1]], 2);
    color("#1565c0") translate([xiao_c[0], xiao_c[1], carrier_back - 1.0]) linear_extrude(1.0) rr(xiao, 1);
    color("#9e9e9e") translate([xiao_c[0], -45.0 + 3.6, carrier_back - 1.0 - 3.2]) linear_extrude(3.2) rr([8.9, 7.3], 1.4);
    color("#6a1b9a") translate([tca_c[0], tca_c[1], carrier_back - 1.6]) linear_extrude(1.6) rr(tca, 1.5);
  }
}

module front_parts(e=0) {
  translate([0, 0, e]) {
    color("#eceff1") translate([disp_c[0], disp_c[1], zf - 1.6]) linear_extrude(1.6) rr(disp_mod, 1);
    color("#cfd8dc") translate([disp_c[0] + disp_off[0], disp_c[1] + disp_off[1], zf]) linear_extrude(0.02) rr(disp_act, 0.5);
    color("#c0392b") translate([rfid_c[0], rfid_c[1], zf + FACE - rfid_floor - 1.6]) linear_extrude(1.6) rr(rfid_mod - [0.6, 0.6], 0.5);
    color("#111") translate([buzz_c[0], buzz_c[1], zf - 9.5]) cylinder(d=12, h=9.5);
    color("#ff5252") translate([led_c[0], led_c[1], zf - 4]) cylinder(d=3, h=5.5);
  }
}

module tamper_part() {
  color("#222") translate([tamper_c[0], tamper_c[1], LID_T]) linear_extrude(3.5) square(6, center=true);
}

/* ---------- 1:1-mal for hullkortet ---------- */
module stroke(t=0.25) { difference() { children(); offset(-t) children(); } }
module template() {
  translate(-board_c) {
    stroke(0.3) translate(board_c) square(board, center=true);
    for (i = [0:14]) {
      p = i < 12 ? num_pos(i) : mode_pos(i - 12);
      translate(p) {
        stroke(0.25) square(6, center=true);
        for (sx = [-1, 1]) for (sy = [-1, 1]) translate([sx*3.81, sy*2.54]) stroke(0.2) circle(d=1.4);
        square([3, 0.15], center=true); square([0.15, 3], center=true);
        translate([0, -5.2]) text(i < 12 ? num_txt[i] : mode_txt[i - 12], size=2, font=FONT, halign="center", valign="center");
      }
    }
    for (p = board_pads()) translate(p) stroke(0.2) square(3.2, center=true);
    translate(board_c + [0, -board[1]/2 - 4]) text("SKJOLD hullkort 90 x 70, sett fra fronten. Firkanter i kanten: klemmeputer (hold fri).", size=2, font=FONT, halign="center");
    translate(board_c + [0, -board[1]/2 - 8]) text("Kontroll: streken under skal være 50 mm", size=2, font=FONT, halign="center");
    translate(board_c + [-25, -board[1]/2 - 11]) square([50, 0.4]);
  }
}

/* ---------- Velg del ---------- */
if (part == "front")    rotate([0, 180, 0]) front();                                   // print med fronten ned
if (part == "insert")   rotate([0, 180, 0]) insert();                                  // print med fronten ned
if (part == "carrier")  translate([0, 0, -carrier_back]) carrier();                  // baksiden ned
if (part == "lid")      color("#e9ecef") lid();
if (part == "keys")     rotate([0, 180, 0]) keys_print();                              // print med toppen ned
if (part == "modekeys") rotate([0, 180, 0]) modekeys_print();
if (part == "keys_text")     rotate([0, 180, 0]) keys_print(true);
if (part == "modekeys_text") rotate([0, 180, 0]) modekeys_print(true);
if (part == "front_logo")    rotate([0, 180, 0]) front_logo();
if (part == "insert_nfc")    rotate([0, 180, 0]) insert_nfc();
if (part == "template") template();

if (part == "assembly") {
  colored_front();
  front_parts();
  colored_insert();
  colored_keys();
}
if (part == "inside") {
  colored_front();
  colored_insert();
  front_parts();
  board_parts();
  carrier_parts();
  tamper_part();
}
if (part == "exploded") {
  color("#e9ecef") lid();
  tamper_part();
  carrier_parts(18);
  board_parts(34);
  front_parts(72);
  colored_front(58);
  colored_insert(82);
  colored_keys(80);
}
